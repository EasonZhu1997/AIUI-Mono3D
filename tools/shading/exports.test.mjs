import test from 'node:test'
import assert from 'node:assert/strict'
import * as root from 'aiui-mono3d'
import {createLighting} from 'aiui-mono3d/lighting'
import {drawDepthSegment,segmentBytes} from 'aiui-mono3d/lighting-lines'
import {depthOutline} from 'aiui-mono3d/outline'
import {renderSamplePose2x} from 'aiui-mono3d/lighting-cache'

test('optional lighting resolves without extending the stock entry',()=>{
  assert.equal(segmentBytes,76)
  for(const [key,fn] of Object.entries({createLighting,drawDepthSegment,depthOutline,renderSamplePose2x})){
    assert.equal(typeof fn,'function')
    assert(!(key in root))
  }
})
