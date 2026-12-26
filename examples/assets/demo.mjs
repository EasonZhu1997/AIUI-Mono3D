import {readFileSync} from 'node:fs'
import {misaPack,kernel,version} from './misa.mjs'
import {serve} from './server.mjs'

const source=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const pack=misaPack()
const bundle=['../../lib/asset-io.js','../../lib/assets.js','./actor.js']
  .map(source).join('\n').replace(/^import .*$/gm,'').replace(/^export /gm,'')
const html=source('./demo.html.in')
  .replace('// LIBRARY',()=> '/*\n'+source('../../LICENSE')+'*/\n'+bundle)
  .replace('/* DATA */null',()=>JSON.stringify({manifest:pack.manifest,version,
    kernel:kernel.toString('base64'),builtin:pack.builtin.toString('base64')}))
const port=Number(process.argv[2]??0)
if(process.argv.length>3||!Number.isInteger(port)||port<0||port>65535)
  throw Error('node examples/assets/demo.mjs [local port]')
const server=await serve(pack,{html,port})
console.log(server.url)
