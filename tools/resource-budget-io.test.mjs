import assert from 'node:assert/strict'
import test from 'node:test'
import {getEventListeners} from 'node:events'
import {setImmediate as drain} from 'node:timers/promises'
import {inkReader,webReader,opfsStore,sha256} from '../lib/asset-io.js'
import {AssetLoader} from '../lib/assets.js'
import {createResourceBudget} from '../lib/resource-budget.js'
import {buildAssets} from './assets.mjs'

const data=Uint8Array.of(1,3,5),version='budgets'
const {manifest}=buildAssets({version,assets:{one:data}})
const part=manifest.assets[0].chunks[0],hash=part.sha256
const cancelled={name:'AbortError'}

test('reader charges one shared transfer, two assemblies and no double count for injected reader',async()=>{
  const ready=Promise.withResolvers(),response=Promise.withResolvers()
  let discarded=0
  const read=webReader('fixture',{fetch(){ready.resolve();return response.promise}})
  const loader=new AssetLoader(manifest,{read,version,store:null})
  const budget=createResourceBudget([{kind:'io',resource:read},{kind:'loader',resource:loader}],
    {limitBytes:data.length})
  const requests=[1,2].map(()=>assert.rejects(loader.load('one'),cancelled))
  await ready.promise
  assert.equal(loader.stats.shared,1)
  assert.equal(budget.stats().bytes,9)
  assert.equal(budget.stats().borrowedBytes,0)
  assert.equal(read.stats().active,1)
  assert.equal((await budget.enforce()).bytes,0)
  await Promise.all(requests)
  response.resolve({status:200,body:{getReader:assert.fail,cancel(){discarded++}}})
  await drain()
  assert.equal(discarded,1)
  assert.equal(loader.stats.requests,1)
  assert.equal(loader.stats.receivedBytes,0)
  assert.equal(read.stats().active,0)
  assert.equal(read.stats().lastError,null)
  await budget.dispose()
  await assert.rejects(read(part),/disposed/)
})

test('wx reentrant cancellation before request returns aborts once and ignores late callbacks',async()=>{
  let aborts=0,late,reads=0
  const read=inkReader('fixture',{request(options){
    late=options
    if(++reads===1)read.pressure()
    else options.success({statusCode:200,data:data.buffer})
    return {abort(){aborts++;return Promise.reject(Error('already ended'))}}
  }})
  const controller=new AbortController()
  await assert.rejects(read({...part,signal:controller.signal}),cancelled)
  assert.equal(getEventListeners(controller.signal,'abort').length,0)
  late.success({get statusCode(){assert.fail('late result')}})
  late.fail()
  assert.equal(read.stats().bytes,0)
  assert.equal(aborts,1)
  assert.deepEqual(await read(part),data)
  read.dispose()
  read.dispose()
  await assert.rejects(read(part),/disposed/)
  assert.equal(aborts,1)
})

test('a stalled transport digest can be retired without touching a newer request',async()=>{
  const start=Promise.withResolvers(),late=Promise.withResolvers()
  let first=true
  const read=webReader('fixture',{fetch:()=>new Response(data),digest(bytes){
    if(!first)return sha256(bytes)
    first=false;start.resolve();return late.promise
  }})
  const old=assert.rejects(read(part),cancelled)
  await start.promise
  read.pressure()
  assert.equal(read.stats().bytes,0)
  await old
  assert.deepEqual(await read(part),data)
  const after=read.stats()
  late.reject(Error('stale digest'))
  await drain()
  assert.deepEqual(read.stats(),after)
  read.dispose()
})

test('a throwing native request preserves its error and cannot publish a later callback',async()=>{
  const error=Error('request shim failed')
  let saved
  const read=inkReader('fixture',{request(options){saved=options;throw error}})
  await assert.rejects(read(part),actual=>actual===error)
  const state=read.stats()
  assert.equal(state.lastError,error.message)
  assert.equal(state.bytes,0)
  saved.success({statusCode:200,data:data.buffer})
  saved.fail()
  await drain()
  assert.deepEqual(read.stats(),state)
  read.dispose()
})

// Controlled OPFS doubles: real Node digest, no disk or power-loss claim.
function volume(){
  const files=new Map(),removed=[],opened=[]
  const state={files,removed,opened}
  const dir={
    keys:()=>files.keys(),
    removeEntry(name,options){
      assert.deepEqual(options,{recursive:false})
      removed.push(name)
      files.delete(name)
    },
    getFileHandle(name,{create}){
      opened.push(name)
      if(!files.has(name)){
        if(!create)throw Object.assign(Error('missing'),{name:'NotFoundError'})
        files.set(name,new Uint8Array())
      }
      if(files.get(name)==='directory')throw Object.assign(Error('directory'),{name:'TypeMismatchError'})
      return {
        getFile(){
          const copy=files.get(name).slice()
          return {size:copy.length,arrayBuffer(){return state.onRead?.(name,copy)??copy.buffer}}
        },
        createWritable(){
          return {
            write(bytes){files.set(name,bytes.slice())},
            close(){return state.onClose?.()},
            abort(){}
          }
        }
      }
    }
  }
  state.open=options=>opfsStore({getDirectory:()=>({getDirectoryHandle:()=>dir})},options)
  return state
}

test('OPFS exposes reservations and persistent bytes separately, discards a late read and reopens offline',async()=>{
  const disk=volume()
  disk.files.set(hash,data)
  const store=disk.open()
  const manager=createResourceBudget([{kind:'store',resource:store}],{limitBytes:0})
  assert.equal(manager.stats().persistentKnown,false)
  assert.equal(await store.usage(),3)
  assert.equal(manager.stats().persistentBytes,3)
  assert.equal(manager.stats().bytes,0)
  const late=Promise.withResolvers(),started=Promise.withResolvers()
  disk.onRead=()=>{started.resolve();return late.promise}
  const abandoned=assert.rejects(store.get(hash,3),cancelled)
  await started.promise
  assert.equal(manager.stats().bytes,3)
  assert.equal(store.resourceStats().active,1)
  const trimmed=await manager.enforce()
  assert.equal(trimmed.bytes,0)
  assert.equal(trimmed.persistentBytes,3)
  assert(!store.resourceStats().indexed)
  await abandoned
  disk.onRead=null
  assert.deepEqual(await store.get(hash,3),data)
  await manager.dispose()
  late.reject(Error('revoked file'))
  await drain()
  assert.equal(store.resourceStats().bytes,0)
  assert.equal(store.resourceStats().active,0)
  const reopened=disk.open()
  const offline=new AssetLoader(manifest,{version,store:reopened,read:assert.fail})
  assert.deepEqual(await offline.load('one',{offline:true}),data)
  assert.equal(offline.stats.requests,0)
  await offline.dispose()
  await reopened.dispose()
  assert.deepEqual(disk.removed,[])
})

test('a manifest-scoped cold scan repairs only its own torn keys, protecting unknown names and directories',async()=>{
  const disk=volume(),other='a'.repeat(64),folder='b'.repeat(64)
  const names=[other,hash+'.tmp','settings','C'.repeat(64)]
  for(const name of names)disk.files.set(name,Uint8Array.of(9))
  disk.files.set(folder,'directory')
  disk.files.set(hash,Uint8Array.of(1))
  const keys=[hash,folder]
  const store=disk.open({managedKeys:keys})
  keys.push(other)
  assert.equal(await store.usage(),0)
  assert.deepEqual(disk.removed,[hash])
  for(const name of names){
    assert(!disk.opened.includes(name))
    assert.deepEqual(disk.files.get(name),Uint8Array.of(9))
  }
  assert.equal(disk.files.get(folder),'directory')
  await assert.rejects(store.remove(folder),{name:'TypeMismatchError'})
  assert.equal(disk.files.get(folder),'directory')
  await assert.rejects(store.get(other,1),/unmanaged/)
  await assert.rejects(store.remove(other),/unmanaged/)
  await assert.rejects(store.put(other,data),/unmanaged/)
  assert(await store.put(hash,data))
  await store.removeInvalid(hash)
  assert.deepEqual(await store.get(hash,3),data)
  assert.equal(await store.usage(),3)
  await store.dispose()
})

test('a late OPFS namespace open cannot report success for a disposed handle',async()=>{
  const opening=Promise.withResolvers()
  const store=opfsStore({getDirectory:()=>opening.promise})
  const pending=assert.rejects(store.ready(),/disposed/)
  await store.dispose()
  opening.resolve({getDirectoryHandle:()=>({keys(){},getFileHandle(){}})})
  await pending
})

test('an old torn snapshot cannot delete a verified replacement encountered during repair',async()=>{
  const disk=volume()
  disk.files.set(hash,Uint8Array.of(1))
  disk.onRead=()=>{disk.files.set(hash,data)}
  const store=disk.open()
  assert.equal(await store.usage(),3)
  assert.deepEqual(await store.get(hash,3),data)
  assert.deepEqual(disk.removed,[])
  await store.dispose()
})

test('a committed file survives temporary readback denial, a later verification can recover',async()=>{
  const disk=volume()
  disk.onClose=()=>{disk.onRead=()=>{throw Error('read denied')}}
  const store=disk.open()
  await assert.rejects(store.put(hash,data),/read denied/)
  assert.deepEqual(disk.removed,[])
  assert.deepEqual(disk.files.get(hash),data)
  assert.equal(store.resourceStats().persistentBytes,null)
  disk.onRead=null
  assert.equal(await store.usage(),3)
  assert.equal(store.resourceStats().persistentBytes,3)
  await store.dispose()
})

// The host keeps the old promise pending until after both close and the
// assertion. No timer or eventual completion can make cancellation pass.
for(const stage of ['root','directory','iterator','handle','file','bytes','digest','repair']){
  for(const rejectLate of [false,true]){
    test('cold usage detaches a stalled '+stage+' before late '+(rejectLate?'reject':'resolve'),async()=>{
      const entered=Promise.withResolvers(),late=Promise.withResolvers(),events=[]
      let opens=0,reads=0,verified=0,returns=0
      const stall=()=>{entered.resolve();return late.promise}
      const file={size:3,arrayBuffer(){reads++;return stage==='bytes'||stage==='repair'&&reads===2?stall():data.buffer}}
      const handle={getFile(){return stage==='file'?stall():file}}
      const dir={
        keys(){
          let next=false
          return {
            [Symbol.asyncIterator](){return this},
            next(){
              if(stage==='iterator')return stall()
              if(next)return {done:true}
              next=true
              return {value:hash,done:false}
            },
            return(){returns++;return Promise.reject(Error('iterator closed late'))}
          }
        },
        getFileHandle(){opens++;return stage==='handle'?stall():handle},
        removeEntry(){events.push('removed')}
      }
      const top={getDirectoryHandle(){return stage==='directory'?stall():dir}}
      const store=opfsStore({getDirectory(){return stage==='root'?stall():top}},{digest(){
        verified++
        if(stage==='digest')return stall()
        return '0'.repeat(64)
      }})
      const reading=store.usage().then(()=>assert.fail('stale usage resolved'),error=>{
        assert.equal(error.name,'AbortError')
        events.push('aborted')
      })
      await entered.promise
      const pressure=store.pressure().then(()=>events.push('released'))
      const done=store.dispose()
      assert.equal(store.dispose(),done)
      const closed=done.then(()=>events.push('closed'))
      await drain()
      assert.deepEqual(events,['aborted','released','closed'])
      assert.equal(returns,['iterator','handle','file','bytes','digest'].includes(stage)?1:0)
      const before=store.resourceStats()
      assert.equal(before.bytes,0)
      assert.equal(before.queued,0)
      assert.equal(before.active,0)
      assert.equal(before.indexed,false)
      assert.equal(before.lastError,null)
      const atClose=[opens,reads,verified,returns]
      if(rejectLate)late.reject(Error('late host failure'))
      else late.resolve(({root:top,directory:dir,iterator:{value:hash,done:false},
        handle,file,bytes:data.buffer,digest:'0'.repeat(64),repair:data.buffer})[stage])
      await Promise.all([reading,pressure,closed])
      await drain()
      assert.deepEqual(store.resourceStats(),before)
      assert.deepEqual([opens,reads,verified,returns],atClose)
      assert.deepEqual(events,['aborted','released','closed'])
    })
  }
}

test('pressure aborts only older cold scans, retry can finish before the old directory opens',async()=>{
  const entered=Promise.withResolvers(),late=Promise.withResolvers()
  let count=0,staleOpens=0
  const dir={keys:()=>[],getFileHandle:assert.fail}
  const store=opfsStore({getDirectory(){
    if(++count===1){entered.resolve();return late.promise}
    return {getDirectoryHandle:()=>dir}
  }})
  const first=assert.rejects(store.usage(),cancelled)
  const queued=assert.rejects(store.usage(),cancelled)
  await entered.promise
  const clearing=store.pressure()
  const fresh=store.usage()
  await drain()
  assert.equal(store.resourceStats().queued,0)
  await Promise.all([first,queued,clearing])
  assert.equal(await fresh,0)
  late.resolve({getDirectoryHandle(){staleOpens++;return dir}})
  await drain()
  assert.equal(staleOpens,0)
  assert.equal(await store.usage(),0)
  assert.equal(count,2)
  assert.equal(store.resourceStats().lastError,null)
  await store.dispose()
})

test('a stalled usage cannot block an earlier queued writer or let close overtake its commit',async()=>{
  const disk=volume(),entered=Promise.withResolvers(),late=Promise.withResolvers()
  const commit=Promise.withResolvers(),events=[],other=Uint8Array.of(2)
  const second=await sha256(other)
  disk.files.set(hash,data)
  disk.onRead=()=>{
    disk.onRead=null
    entered.resolve()
    return late.promise
  }
  disk.onClose=()=>{events.push('close writer');return commit.promise}
  const store=disk.open({digest:bytes=>bytes.length===1?second:hash})
  const usage=assert.rejects(store.usage(),cancelled)
  await entered.promise
  const writing=store.put(second,other).then(ok=>{assert.equal(ok,true);events.push('committed')})
  const pressure=store.pressure().then(()=>events.push('released'))
  const close=store.dispose().then(()=>events.push('disposed'))
  await drain()
  assert.deepEqual(events,['close writer'])
  commit.resolve()
  await Promise.all([usage,writing,pressure,close])
  assert.deepEqual(events,['close writer','committed','released','disposed'])
  late.reject(Error('obsolete snapshot'))
  await drain()
  assert.deepEqual(disk.removed,[])
  assert.equal(store.resourceStats().lastError,null)
  const reopened=disk.open()
  assert.equal(await reopened.usage(),4)
  await reopened.dispose()
})

test('a started repair must finish, but a cancelled scan may not start another removal',async()=>{
  const entered=Promise.withResolvers(),commit=Promise.withResolvers(),events=[]
  const second='b'.repeat(64),unknown='c'.repeat(64)
  const dir={
    keys:()=>[unknown,hash,second,'settings'],
    getFileHandle(name){
      assert([hash,second].includes(name))
      return {getFile:()=>({size:0})}
    },
    removeEntry(name){events.push(name);entered.resolve();return commit.promise}
  }
  const store=opfsStore({getDirectory:()=>({getDirectoryHandle:()=>dir})},{managedKeys:[hash,second]})
  const usage=assert.rejects(store.usage(),cancelled)
  await entered.promise
  const pressure=store.pressure().then(()=>events.push('released'))
  const close=store.dispose().then(()=>events.push('disposed'))
  await drain()
  assert.deepEqual(events,[hash])
  commit.resolve()
  await Promise.all([usage,pressure,close])
  assert.deepEqual(events,[hash,'released','disposed'])
  assert.equal(store.resourceStats().queued,0)
})

test('dispose alone can reenter next and retire a stuck iterator return exactly once',async()=>{
  const step=Promise.withResolvers(),cleanup=Promise.withResolvers()
  let closed,returns=0
  const dir={keys:()=>({
    [Symbol.asyncIterator](){return this},
    next(){closed=store.dispose();return step.promise},
    return(){returns++;return cleanup.promise}
  })}
  const store=opfsStore({getDirectory:()=>({getDirectoryHandle:()=>dir})})
  const usage=assert.rejects(store.usage(),cancelled)
  await drain()
  assert.equal(store.resourceStats().queued,0)
  assert.equal(closed,store.dispose())
  await Promise.all([usage,closed])
  step.reject(Error('late step'))
  cleanup.reject(Error('late cleanup'))
  await drain()
  assert.equal(returns,1)
  assert.equal(store.resourceStats().lastError,null)
})
