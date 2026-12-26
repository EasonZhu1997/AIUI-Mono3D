import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {sampleSession} from './sample.mjs'
import {writeReview} from './review.mjs'

const [destination,input,...rest]=process.argv.slice(2)
if(!destination?.trim()||destination.startsWith('--')||rest.length)
  throw Error('node tools/inspect/run.mjs <new directory> [--misa | session.json]')
const session=!input?sampleSession():input==='--misa'?
  (await import('./misa.mjs')).misaSession():JSON.parse(readFileSync(input,'utf8'))
const reports=writeReview(resolve(destination),session)
for(const {action,variant,frames,skipped,counts} of reports)
  console.log(action,variant,frames,'frames,',skipped.length,'skipped',JSON.stringify(counts))
console.log(resolve(destination,'index.html'))
