import test from 'node:test'
import assert from 'node:assert/strict'
import {waitForStage} from './stage-browser.mjs'

test('Stage preview waits for playback, replay for both success signals',async()=>{
  const playing={status:'播放中',error:''}
  const passed={status:'首帧回放通过',test:'passed',error:''}
  await waitForStage('preview',()=>playing)
  const pending=[playing,{...passed,test:undefined},{...playing,test:'passed'},passed]
  await waitForStage('replay',async()=>pending.shift())
  assert.equal(pending.length,0)
})

test('Stage propagates the page error even after a positive flag',async()=>{
  const state={status:'首帧回放通过',test:'passed',error:'恢复首帧错误 <1>'}
  await assert.rejects(waitForStage('replay',()=>state),{message:state.error})
  await assert.rejects(waitForStage('preview',()=>({test:'failed',status:'播放中',error:''})),/preview failed/)
})

test('Stage rejects incomplete replay and stalled reads on the same deadline',async()=>{
  await assert.rejects(waitForStage('replay',()=>({status:'首帧回放通过',error:''}),0),/replay timed out/)
  await assert.rejects(waitForStage('preview',()=>new Promise(()=>{}),5),/preview timed out/)
})
