import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {misaPack,kernel,version} from './misa.mjs'
import {serve} from './server.mjs'
import {bundleModules} from '../../tools/bundle.mjs'

const source=file=>readFileSync(new URL(file,import.meta.url),'utf8')
export function assetPage(pack){
  const bundle=bundleModules(['lib/asset-io.js','lib/assets.js','lib/host-capabilities.js',
    'lib/resource-budget.js','examples/assets/session.js','examples/assets/actor.js'])
  return source('./demo.html.in')
    .replace('// LIBRARY',()=> '/*\n'+source('../../LICENSE')+'*/\n'+bundle)
    .replace('/* DATA */null',()=>JSON.stringify({manifest:pack.manifest,version,
      kernel:kernel.toString('base64'),builtin:pack.builtin.toString('base64')}))
}
if(import.meta.main??(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)){
  const port=Number(process.argv[2]??0)
  if(process.argv.length>3||!Number.isInteger(port)||port<0||port>65535)
    throw Error('node examples/assets/demo.mjs [local port]')
  const pack=misaPack(),server=await serve(pack,{html:assetPage(pack),port})
  console.log(server.url)
}
