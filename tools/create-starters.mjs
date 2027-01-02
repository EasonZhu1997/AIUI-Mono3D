// Three self-contained local pages. Only public repository sources are used.
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {bundleModules,checkInlinePage} from './bundle.mjs'
import {cubePage} from '../examples/cube-lab/build.mjs'
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs'
import {createInkStarters,runnerModules} from './starter-projects.mjs'

const {positionals:[out,lang,...extra],values}=parseArgs({
  options:{projects:{type:'boolean'},renderer:{type:'string'},host:{type:'string'},
    'no-native':{type:'boolean'},preview:{type:'boolean'}},allowPositionals:true})
const {projects}=values
if(!projects&&Object.keys(values).length)throw Error('Ink options require --projects')
if(!out?.trim()||extra.length||lang!==undefined&&!['zh','en','ja','fr'].includes(lang))
  throw Error('node tools/create-starters.mjs <new directory> [zh|en|ja|fr] [--projects]')
if(lstatSync(out,{throwIfNoEntry:false}))throw Error('EEXIST: choose a new directory')
const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const runner=bundleModules(runnerModules)
const draw=`"use strict";
${runner}
const ctx=document.querySelector('canvas').getContext('2d')
const actor=createRunner(ctx,'misa')
actor.draw(0.2,0)
`
if(/<\/script/i.test(draw))throw Error('Invalid embedded character script')
const still=`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mono3D · Misa</title>
<style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#000}
canvas{width:min(100%,480px);height:auto}</style>
<canvas width="480" height="352" aria-label="Misa"></canvas>
<script>${draw}</script>
`
const files={'static.html':still,'cube.html':cubePage(),'gym.html':gymOffline(lang),
  LICENSE:read('LICENSE'),'ASSETS.md':read('examples/characters/misa-taichi/ASSETS.md'),
  'THREE-LICENSE.txt':read('examples/characters/THREE-LICENSE.txt')}
for(const [file,html] of Object.entries(files))if(file.endsWith('.html'))checkInlinePage(file,html)
let target
if(projects){
  const {targetArgs,targetRenderer}=await import('./ink-target.mjs')
  const route=targetArgs(process.argv.slice(2))
  target={...route.target,requirements:{headTracking:!route.preview}}
  console.log(JSON.stringify(targetRenderer({...target,scene:'model'})))
}
mkdirSync(resolve(out))
for(const [file,source] of Object.entries(files))writeFileSync(join(out,file),source,{flag:'wx'})
if(projects)await createInkStarters(join(out,'projects'),lang,target)
console.log(Object.keys(files).join('\n'))
if(projects)console.log('projects/static\nprojects/cube\nprojects/gym')
