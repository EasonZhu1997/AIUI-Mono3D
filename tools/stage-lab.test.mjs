import test from 'node:test'
import assert from 'node:assert/strict'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {trainingStage} from '../examples/stage-lab/training.js'
import {loadCharacter} from '../lib/character.js'
import {SceneCamera} from '../lib/camera.js'
import {defineStage} from '../lib/stage.js'

// Test the uncut actor, not a post-crop count. A model entirely outside the
// viewport would otherwise pass an edge-only check.
test('both preview actors including gloves and rope fit every slider stop and every source pose',async t=>{
  const {files,meta}=gymAssets(),tracks=gymTracks(meta,id=>files[id])
  const camera=new SceneCamera({simulation:true})
  camera.setMode('simulate')
  camera.show()
  let poses=0,minMargin=Infinity
  for(const layer of defineStage(trainingStage).layers){
    const {crop,asset,transform}=layer
    const actor=await loadCharacter(meta.cast.find(d=>d.id===asset),files[asset])
    for(const clip of meta.tracks.slice(1)){
      const sample=await tracks.select(clip)
      for(let degrees=-3.5;degrees<=3.5;degrees+=.5){
        const a=degrees*Math.PI/360
        camera.simulate([0,Math.sin(a),0,Math.cos(a)])
        const view={matrix:camera.view().matrix,yaw:transform.yaw}
        for(let row=0;row<clip.frames;row++){
          const bytes=actor.frame(sample(row),view,{rope:clip.id==='rope'?row*2*Math.PI/clip.frames:-1})
          let margin=Infinity
          for(let i=3;i<bytes.length;i+=4)if(bytes[i]){
            const x=(i>>2)%480-240+transform.x-crop.x
            const y=Math.floor((i>>2)/480)-176+transform.y-crop.y
            margin=Math.min(margin,x,y,crop.width-1-x,crop.height-1-y)
          }
          assert(margin>=0&&margin!==Infinity,[asset,clip.id,row,degrees,margin].join('/'))
          minMargin=Math.min(minMargin,margin)
          poses++
        }
      }
    }
    actor.dispose()
  }
  camera.dispose()
  await tracks.dispose()
  assert.equal(poses,2*15*(72+150+30))
  t.diagnostic(JSON.stringify({poses,minMargin}))
})
