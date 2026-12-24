// Build the offline demo from our local ES modules. No npm dependencies.
import {readFileSync,writeFileSync} from 'node:fs';
import {offline} from '../examples/characters/misa-taichi/preview.mjs';
import {syncHorse} from './horse-kernel.mjs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=name=>readFileSync(name,'utf8').replaceAll('\r\n','\n');
const files=['lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/tubes.js','examples/orbit.js','examples/tubes.js'];
const source=files.map(x=>read(x).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
if(/^(import|export) /m.test(source))throw Error('unhandled module syntax');
const mark=readFileSync('assets/brand/mark.svg').toString('base64');
const word=read('assets/brand/mono3d-dark.svg');
const home=offline();
if(process.argv.includes('--check')){
  if(home!==read('index.html'))throw Error('Stale Tai Chi page. Run npm run demo');
}else writeFileSync('index.html',home);
const page=read('examples/lab.html.in').replace('__VERSION__',JSON.parse(read('package.json')).version)
 .replace('__LOGO__',()=>word).replace('__MARK__',mark)
 .replace('// BUNDLE',()=>source)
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

const snapshot=read('demo.html');
const horse=syncHorse(snapshot,readFileSync('assets/mono3d.wasm'));
if(horse!==snapshot){
  if(process.argv.includes('--check'))throw Error('Stale horse kernel. Run npm run demo');
  writeFileSync('demo.html',horse);
}
