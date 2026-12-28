// Exercise the actual generated onKeyUp. Keep the original event and its method
// separate: getting a method can retire the page before the method is entered.
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'

export async function checkTimedCancellation(t,layered,open){
  const selects=['ArrowUp','ArrowDown','KeyR']
  const handled=['ArrowLeft','ArrowRight','Enter','Space','KeyP','ArrowUp','ArrowDown']
  if(layered)handled.push('KeyR')
  const scope=layered?'layered':'ordinary'
  const run=(name,check)=>t.test('timed '+scope+' cancellation '+name,async()=>{
    const {page,host}=await open(),sent=[]
    if(layered){
      const actions=page.actions,key=actions.key
      actions.key=function(e){
        assert.equal(this,actions)
        sent.push(e.code)
        return key.call(this,e)
      }
    }
    try{check(page,sent)}
    finally{
      page.onUnload()
      await turn()
      assert(!page.loop&&!page.actions&&!host.timer&&!host.raf)
    }
  })
  const back=page=>page.onKeyUp({code:'Backspace'})
  await run('preserves every valid dispatch, receiver and argument list',(page,sent)=>{
    for(const code of handled){
      let reads=0,calls=0
      const method=new Proxy(function(){
        assert.equal(this,e)
        assert.equal(arguments.length,0)
        calls++
      },{get(){assert.fail('read a property of the host method')}})
      const e={code,get preventDefault(){assert.equal(this,e);reads++;return method}}
      page.onKeyUp(e)
      assert.deepEqual([reads,calls],[1,1],code)
      page.onKeyUp(e)
      page.onKeyUp({code,repeat:true,get preventDefault(){assert.fail('repeat')}})
      assert.deepEqual([reads,calls],[2,2],code)
    }
    assert.deepEqual(sent,layered?selects.flatMap(code=>[code,code]):[])
    for(const code of ['Unknown','Backspace','KeyT','keyr',...(layered?[]:['KeyR'])])
      page.onKeyUp({code,get preventDefault(){assert.fail(code)}})
    page.onHide()
    page.onKeyUp({code:'ArrowRight',get preventDefault(){assert.fail('hidden')}})
  })

  for(const phase of ['get','call']){
    await run(phase+' of every handled key may exit',(page,sent)=>{
      for(const code of handled){
        let reads=0,calls=0
        const e={code,get preventDefault(){
          reads++
          if(phase==='get')back(page)
          return function(){
            assert.equal(this,e)
            calls++
            if(phase==='call')back(page)
          }
        }}
        page.onKeyUp(e)
        assert.deepEqual([reads,calls],[1,phase==='get'?0:1],code)
      }
      assert.deepEqual(sent,[])
    })
    for(const cause of ['hide','reshow','unload','reselect','replace','ignored']){
      await run(phase+' with '+cause,(page,sent)=>{
        const loop=page.loop,entered=[]
        let reads=0,nested=0,retired=false
        const other={code:'ArrowDown',preventDefault(){assert.equal(this,other);nested++}}
        function change(){
          if(cause==='hide'||cause==='reshow')page.onHide()
          if(cause==='reshow')page.onShow()
          if(cause==='unload')page.onUnload()
          if(cause==='reselect')page.onKeyUp(other)
          if(cause==='replace')page.loop={...loop}
          if(cause==='ignored'){
            page.onKeyUp({code:'Unknown'})
            page.onKeyUp({code:'Enter',repeat:true})
            page.onShow()
          }else retired=true
        }
        const e={code:'ArrowRight',get preventDefault(){
          reads++
          if(phase==='get')change()
          return function(){
            entered.push(retired)
            assert.equal(this,e)
            if(phase==='call')change()
          }
        }}
        try{page.onKeyUp(e)}
        finally{if(cause==='replace')page.loop=loop}
        assert.equal(reads,1)
        assert.deepEqual(entered,phase==='call'||cause==='ignored'?[false]:[])
        assert.equal(nested,Number(cause==='reselect'))
        assert.deepEqual(sent,layered&&cause==='reselect'?['ArrowDown']:[])
      })
    }
    await run(phase+' propagates the same thrown object after reentry',(page,sent)=>{
      for(const code of layered?['ArrowRight','KeyR']:['ArrowRight']){
        const fault=Object.freeze({code})
        let reads=0,calls=0
        function fail(){page.onHide();page.onShow();throw fault}
        const e={code,get preventDefault(){
          reads++
          if(phase==='get')fail()
          return function(){assert.equal(this,e);calls++;fail()}
        }}
        assert.throws(()=>page.onKeyUp(e),error=>error===fault)
        assert.deepEqual([reads,calls],[1,Number(phase==='call')])
      }
      assert.deepEqual(sent,[])
    })
  }
  await run('keeps required methods distinct from optional action methods',(page,sent)=>{
    for(const event of [{},{preventDefault:null},{preventDefault:1}])
      assert.throws(()=>page.onKeyUp({code:'ArrowRight',...event}),TypeError)
    if(layered){
      page.onKeyUp({code:'KeyR'})
      page.onKeyUp({code:'KeyR',preventDefault:null})
      assert.throws(()=>page.onKeyUp({code:'KeyR',preventDefault:1}),TypeError)
      assert.deepEqual(sent,['KeyR','KeyR'])
    }
  })
}
