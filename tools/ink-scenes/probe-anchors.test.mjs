// The traced debug pages are built by anchoring on exact source lines (tools/ink-scenes/probe.mjs).
// A change to one of those lines breaks the trace variants of every non-eye, non-gym page. The default
// budget check never builds them, so this runs them here. (0.22: examples/scanout.js banded upload.)
import test from 'node:test'
import assert from 'node:assert/strict'
import {source} from './sources.mjs'

for(const name of ['cube-1x','cube-2x','recording'])
test(name+' trace pages still build against the current scan-out source',async()=>{
  for(const options of [{trace:true},{trace:true,full:true}]){
    const {page}=await source(name,options)
    assert(/\.elapsed\(["']copyMs["']/.test(page),name+' '+JSON.stringify(options))
    assert(/\.elapsed\(["']putMs["']/.test(page),name+' '+JSON.stringify(options))
  }
})
