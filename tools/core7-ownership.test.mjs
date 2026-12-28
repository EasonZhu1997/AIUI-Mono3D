import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {createLoopJobs} from '../lib/playback-jobs.js'
import {opfsStore} from '../lib/asset-io.js'

const lanes=[['timer','setTimeout','clearTimeout',7],['raf','requestAnimationFrame','cancelAnimationFrame',undefined]]
async function collect(){
  await turn()
  global.gc()
  await turn()
  global.gc()
}

for(const [name,request,drop,delay] of lanes){
  for(const action of ['cancel','deliver'])
    test(name+' '+action+' releases an object handle despite archived wakes and replacement',async()=>{
      const archive=[],held=[],calls=[]
      let ref,removed=0
      const host={
        [request](wake){
          archive.push(wake)
          const id={submitted:new Uint8Array(4096)}
          held.push(id)
          ref=new WeakRef(id.submitted.buffer)
          return id
        },
        [drop](id){
          if(id===held[0])removed++
          archive[0]()
        }
      }
      const slot=createLoopJobs(host,()=>0)[name]
      slot.queue((...args)=>calls.push(args),delay,77,0)
      if(action==='cancel')slot.cancel()
      else archive[0]()
      await collect()
      assert.equal(ref.deref()?.byteLength,4096,'the external owner still holds the submission')
      held.length=0
      host[request]=wake=>{archive.push(wake);return 0}
      slot.queue((...args)=>calls.push(args),delay,88,1)
      archive[0]()
      assert.equal(slot.at,88)
      archive[1]()
      await collect()
      assert.equal(!!ref.deref(),false,'an archived wake must not own a retired handle')
      assert.equal(removed,action==='cancel'?1:0)
      assert.deepEqual(calls,action==='cancel'?[[88,1]]:[[77,0],[88,1]])
      for(const wake of archive)wake()
      assert.equal(calls.length,action==='cancel'?1:2)
    })
  test(name+' registration throw after early callback cannot poison a replacement',()=>{
    const archive=[],calls=[],error=Error('failed registration')
    const host={
      [request](wake){archive.push(wake);wake();throw error},
      [drop](id){calls.push(id)}
    }
    const slot=createLoopJobs(host,()=>0)[name]
    assert.throws(()=>slot.queue(assert.fail,delay,1,0),e=>e===error)
    assert.equal(slot.job,null)
    host[request]=wake=>{archive.push(wake);return 0}
    slot.queue(assert.fail,delay,2,0)
    slot.cancel()
    for(const wake of archive)wake()
    assert.deepEqual(calls,[0])
  })
}

const hash=b=>createHash('sha256').update(b).digest('hex')
for(const reject of [false,true])
  test('OPFS late digest after pressure leaves the new read and queued close intact, reject='+reject,async()=>{
    const first=Uint8Array.of(23,24),second=Uint8Array.of(31,32,33)
    const a=hash(first),b=hash(second)
    const disk=new Map([[a,first],['sentinel',Uint8Array.of(99)]])
    const close=Promise.withResolvers(),old=Promise.withResolvers(),fresh=Promise.withResolvers()
    const dir={
      keys:()=>disk.keys(),
      getFileHandle(name,{create}){
        if(!create&&!disk.has(name))throw Object.assign(Error(),{name:'NotFoundError'})
        return {
          getFile(){const bytes=disk.get(name);return {size:bytes.length,arrayBuffer:()=>bytes.slice().buffer}},
          createWritable(){
            let part
            return {write(data){part=data.slice()},async close(){await close.promise;disk.set(name,part)}}
          }
        }
      }
    }
    const storage={getDirectory:()=>({getDirectoryHandle:()=>dir})}
    let gate
    const store=opfsStore(storage,{digest(bytes){
      if(gate&&hash(bytes)===a){const current=gate;gate=null;return current.promise}
      return hash(bytes)
    }})
    assert.equal(await store.usage(),first.length)
    gate=old
    const stopped=assert.rejects(store.get(a,first.length),{name:'AbortError'})
    await turn()
    assert.equal(gate,null)
    const write=store.put(b,second)
    await turn()
    const pressure=store.pressure()
    await stopped
    gate=fresh
    const active=store.get(a,first.length)
    await turn()
    assert.equal(gate,null)
    if(reject)old.reject(Error('retired verifier'))
    else old.resolve(b)
    await turn()
    assert.equal(store.resourceStats().active,1)
    assert.equal(disk.has(b),false)
    fresh.resolve(a)
    assert.deepEqual(await active,first)
    close.resolve()
    assert.equal(await write,true)
    await pressure
    await store.dispose()
    const again=opfsStore(storage,{digest:hash})
    assert.equal(await again.usage(),first.length+second.length)
    assert.deepEqual(await again.get(a,first.length),first)
    assert.deepEqual(await again.get(b,second.length),second)
    assert.deepEqual(disk.get('sentinel'),Uint8Array.of(99))
    await again.dispose()
  })
