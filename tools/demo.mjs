// Build the offline demo from our local ES modules. No npm dependencies.
import {readFileSync,writeFileSync} from 'node:fs';
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs';
import {syncHorse} from './horse-kernel.mjs';
import {bundleModules} from './bundle.mjs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=name=>readFileSync(name,'utf8').replaceAll('\r\n','\n');
const files=['lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/tubes.js','examples/orbit.js','examples/tubes.js'];
const source=bundleModules(files);
const replay=bundleModules([...files,'examples/replay.js']);
const kernel=readFileSync('assets/mono3d.wasm');
const mark=readFileSync('assets/brand/mark.svg').toString('base64');
const word=read('assets/brand/mono3d-dark.svg');
const home=gymOffline();
const page=read('examples/lab.html.in').replace('__VERSION__',JSON.parse(read('package.json')).version)
 .replace('__LOGO__',()=>word).replace('__MARK__',mark)
 .replace('// BUNDLE',()=>source)
 .replace("'WASM'","'"+kernel.toString('base64')+"'");
const ink=read('examples/replay.ink.in')
 .replace('// BUNDLE',()=>replay)
 .replace('BINARY',JSON.stringify([...kernel]));

// Validate every input before replacing any of the existing demos.
const snapshot=read('demo.html');
const horse=syncHorse(snapshot,kernel);
const pages=[['index.html',home],['recording.html',page],['recording.ink',ink]];
if(horse!==snapshot)pages.push(['demo.html',horse]);
for(const [file,content] of pages){
  if(process.argv.includes('--check')){
    if(content!==read(file))throw Error('Stale '+file+'. Run npm run demo');
  }else writeFileSync(file,content);
}
