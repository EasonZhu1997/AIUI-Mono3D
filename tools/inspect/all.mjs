// Check two independent local inputs. A valid asset pack alone cannot
// establish that a selected review session describes the same motion.
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {report} from '../bench-report.mjs'
import {inspectAssets} from './assets.mjs'
import {writeReview} from './review.mjs'
import {sampleSession} from './sample.mjs'

const usage='npm run inspect:all -- <new directory> <pack directory> <expected version> (--sample | --misa | session.json) [--http]'
const [dest,pack,version,input,flag,...extra]=process.argv.slice(2)
if(dest==='--help'&&pack===undefined){
  console.log(usage+'\nChecks local chunks and an explicit motion review separately. --http verifies local .br/.gz files offline. --sample is synthetic.')
  process.exit(0)
}
const pathArg=s=>s?.trim()&&!s.startsWith('-')
if(![dest,pack,version].every(pathArg)||!pathArg(input)&&!['--sample','--misa'].includes(input)||
   flag!==undefined&&flag!=='--http'||extra.length)throw Error(usage)

const out=resolve(dest)
if(existsSync(out))throw Error('Expected a new output directory')
const http=flag==='--http'
const assets=inspectAssets(resolve(pack),version,{http})
const session=input==='--sample'?sampleSession():input==='--misa'?
  (await import('./misa.mjs')).misaSession():JSON.parse(readFileSync(input,'utf8'))
const reviews=writeReview(out,session)
const summary=report('inspect-local',{assets,http,review:{source:input.startsWith('--')?input.slice(2):'file',reports:reviews.length}})
const file=join(out,'assets.json')
writeFileSync(file,JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
assert.deepEqual(JSON.parse(readFileSync(file)),summary)
assert.equal(JSON.parse(readFileSync(join(out,'report.json'))).length,reviews.length)
console.log(JSON.stringify(summary,null,2))
