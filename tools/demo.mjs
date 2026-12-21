// Build the offline demo from our local ES modules. No npm dependencies.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=name=>readFileSync(name,'utf8').replaceAll('\r\n','\n');
const files=['lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/tubes.js','examples/orbit.js','examples/tubes.js'];
const bundle=list=>list.map(x=>read(x).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
const source=bundle(files);
if(/^(import|export) /m.test(source))throw Error('unhandled module syntax');
const page=read('examples/lab.html.in').replace('// BUNDLE',()=>source+'\n'+bundle(['examples/lab-report.js']))
 .replace("'WASM'","'"+readFileSync('assets/mono3d.wasm').toString('base64')+"'");
if(process.argv.includes('--check')){
  if(page!==read('recording.html'))throw Error('run node tools/demo.mjs');
}else writeFileSync('recording.html',page);
const replay=read('examples/replay.js').replace(/^import .*$/gm,'').replace(/^export /gm,'');
const ink=read('examples/replay.ink.in')
 .replace('// BUNDLE',()=>source+'\n'+replay)
 .replace('BINARY',JSON.stringify([...readFileSync('assets/mono3d.wasm')]));
if(process.argv.includes('--check')){
  if(ink!==read('recording.ink'))throw Error('run node tools/demo.mjs');
}else writeFileSync('recording.ink',ink);
