import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {inspectMotion,inspectionCSV} from '../../lib/inspection.js'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const json=data=>JSON.stringify(data,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v)
const distinct=names=>new Set(names).size===names.length&&names.every(n=>typeof n==='string'&&n.trim())

// Reports are in clip order, then model order. Two models may share one
// track, or use different rigs sampled at the same times. Never resample.
export function analyzeReview({models,clips,options={}}){
  if(![1,2].includes(models?.length)||!distinct(models.map(m=>m.name))||
    !clips?.length||!distinct(clips.map(c=>c.action)))throw RangeError('invalid models or clips')
  return clips.flatMap(({action,fps,loop,start,tracks})=>{
    if(!Array.isArray(tracks)||!tracks.length||tracks.length>models.length||
      !tracks.every(t=>Array.isArray(t)&&t.length===tracks[0].length))throw RangeError('unaligned tracks '+action)
    return models.map(({name,parts,groups},i)=>
      inspectMotion({action,variant:name,parts,fps,loop,start,frames:tracks[i]??tracks[0]},
        {...options,groups:groups??options.groups}))
  })
}

// Use the same transform, camera and export routines as the offline scan.
// The generated file needs neither a server nor access to the source files.
export function reviewHTML(session,reports=analyzeReview(session)){
  const source=['../../lib/inspect-geometry.js','../../lib/inspection.js','viewer.js']
    .map(file=>read(file).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
  const payload=json({session,reports,labels:JSON.parse(read('ui.json'))}).replaceAll('<','\\u003c')
  return read('viewer.html.in').replace('/* LICENSE */',()=> '/*\n'+read('../../LICENSE')+'*/')
    .replace('__LOGO__',()=>read('../../assets/brand/mono3d-dark.svg'))
    .replace('// BUNDLE',()=>source)
    .replace('__DATA__',()=>payload)
}

export function writeReview(directory,session){
  const reports=analyzeReview(session)
  const files={'index.html':reviewHTML(session,reports),'report.json':json(reports)+'\n',
    'report.csv':inspectionCSV(reports),'LICENSE':read('../../LICENSE')}
  mkdirSync(directory)
  for(const [name,contents] of Object.entries(files))writeFileSync(join(directory,name),contents,{flag:'wx'})
  return reports
}
