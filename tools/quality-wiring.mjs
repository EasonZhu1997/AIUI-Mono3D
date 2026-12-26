// Run in the temporary integration export with quality-wiring.patch applied.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createStage} from 'aiui-mono3d/stage'
import {createQualityStage,qualityProfile} from 'aiui-mono3d/quality'
import {createQualityEye} from 'aiui-mono3d/quality/eye'
import {releaseQuality} from 'aiui-mono3d/quality/releases'
import {createPlayback} from 'aiui-mono3d/playback'
import {Clock} from './playback-fixtures.mjs'

test('optional package subpaths and scheduler expose the requested quality and observed rate',()=>{
  for(const api of [createStage,createQualityStage,createQualityEye])assert.equal(typeof api,'function')
  const {profile}=releaseQuality('Misa-eye-v3-B',{hz:40,cacheBytes:4096})
  assert.deepEqual(qualityProfile(profile),profile)
  const host=new Clock()
  const p=createPlayback({profile,host,draw:f=>({hit:f.row!==0})})
  p.play({fps:60,count:150})
  host.advance(250)
  const s=p.stats().quality
  assert.equal(s.profile.kernel,'b')
  assert.equal(s.actualHz,40)
  assert.equal(s.targetHz,40)
  assert.equal(s.hitRate,10/11)
  p.setLowPower(true)
  assert.equal(p.stats().quality.currentHz,15)
  assert.equal(p.stats().quality.powerDowns,1)
  p.dispose()
  const legacy=createPlayback({host,draw(){}})
  assert(!('quality' in legacy.stats()))
  legacy.dispose()
})
