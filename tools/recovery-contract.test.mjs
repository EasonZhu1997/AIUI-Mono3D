// Changed public entry points at 0.20.0, 6d691916. Additions are allowed.
// Keep the independent 0.16.1 package and asset checks intact.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as api from 'aiui-mono3d'
import {verifyModule} from './check-compatibility.mjs'

const functions=names=>Object.fromEntries(names.split(' ').map(k=>[k,'function']))
const base={
  playback:functions('createPlayback createTimeline'),
  'playback-metrics':{PlaybackMetrics:['reset','input','submit','present','report'],samePose:'function'},
  camera:{SceneCamera:['createTurnTriggers','rotate','setMode','simulate','show','hide','pause',
    'release','recenter','checkTracking','view','dispose'],...functions('rotationView turnTrigger')},
  orientation:{Headset:['start','recenter','read','lock','view','stop'],cameraMatrix:'function'},
  dynamic:functions('createDynamicPlayer'),
  input:{GazeController:['reset','focus','dwellProgress','hit','available','update','sample','dispatch',
    'applyInput','dispose'],...functions('sceneHotspots semanticInput stageKeyUp')},
  stage:functions('createMono3DPlayer createStage createStageInput defineScene defineStage stageKeyUp'),
  scene:functions('createMono3DPlayer defineScene'),
  'host-capabilities':functions('bindContext bindDisplay bindHostEvents createResourceLifecycle openContext '+
    'openTile probeContext probeStorage probeTiming submitContext tryPattern'),
  pacing:{FramePacer:['hz','reset','clearWindow','ready','idleMs','submit','sample','advance']}
}
test('0.20.0 playback and host contracts remain available alongside optional recovery and timing',async()=>{
  for(const [path,expected] of Object.entries(base)){
    const entry=await import('aiui-mono3d/'+path)
    verifyModule(path,expected,entry)
    if(!['orientation','dynamic','stage','pacing'].includes(path))
      for(const name of Object.keys(expected))assert.equal(api[name],entry[name],name)
  }
  for(const [path,key] of [['playback-checkpoint','createPlaybackCheckpoint'],['playback-trace','createPlaybackTrace']]){
    assert.equal(typeof api[key],'function')
    assert.equal((await import('aiui-mono3d/'+path))[key],api[key])
  }
  assert.equal(typeof api.SceneCamera.prototype.setFocused,'function')
})
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
test('localized integration guides share live opt-in APIs and the offline commands resolve',()=>{
  const doc=read('docs/PLAYBACK-RECOVERY.md')
  const {scripts}=JSON.parse(read('package.json'))
  assert(scripts.test.includes('npm run test:recovery'))
  for(const key of ['trace:head','trace:stalls','trace:cadence','bench:stalls','test:recovery']){
    assert.ok(doc.includes(key),key)
    const files=scripts[key].split(' ').filter(t=>t.endsWith('.mjs'))
    assert(files.length)
    for(const path of files)assert(existsSync(new URL('../'+path,import.meta.url)),path)
  }
  for(const suffix of ['','.en','.ja','.fr']){
    const guide=read('docs/INTEGRATION'+suffix+'.md')
    assert(guide.includes('](PLAYBACK-RECOVERY.md)'))
    for(const key of ['createPlaybackCheckpoint','createPlaybackTrace','createPlayback','startMs','SceneCamera.setFocused'])
      assert(guide.includes(key)&&doc.includes(key),suffix+' '+key)
  }
})
