// Usage: node tools/glb/bake.mjs model.glb output-dir --clip Walk
import {parseArgs} from 'node:util';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';
import {bakeSequence,SequencePlayer} from '../../lib/sequence.js';
import {wrapSequence} from '../sequence-asset.mjs';
import {createScene,loadModel} from './scene.mjs';

const options=Object.fromEntries(['clip','fps','yaw','levels','scale','max-interval','max-bytes']
  .map(name=>[name,{type:'string'}]));
const {values:v,positionals}=parseArgs({options:{...options,list:{type:'boolean'}},allowPositionals:true});
const [input,dir]=positionals;
if(positionals.length!==(v.list?1:2))throw Error('expected model.glb --list OR model.glb new-directory [--clip Walk]');
const model=await loadModel(readFileSync(input));
if(v.list){
  const clips=model.animations.map((a,index)=>({index,name:a.name,seconds:a.duration}));
  console.log(JSON.stringify(clips.length?clips:[{index:0,name:'turntable',seconds:2}],null,2));
}else{
  const number=(name,fallback,min,max)=>{
    const x=Number(v[name]??fallback);
    if(!Number.isInteger(x)||x<min||x>max)throw Error('invalid --'+name);
    return x;
  };
  const fps=number('fps',40,1,240),scale=number('scale',1,1,2);
  const levels=number('levels',11,2,255),yaw=number('yaw',0,-360,360);
  const maxKeyInterval=number('max-interval',fps*2,1,65535);
  const maxBytes=number('max-bytes',16*1024*1024,1,2**28-5);
  const clip=v.clip==null?0:/^\d+$/.test(v.clip)?Number(v.clip):model.animations.findIndex(c=>c.name===v.clip);
  const {draw,animation,count,duration}=await createScene(model,{clip,fps,scale,levels,yaw});
  const bytes=bakeSequence({count,draw,fps,maxBytes,keyInterval:'auto',maxKeyInterval});
  const player=new SequencePlayer(bytes),{data,offset}=wrapSequence(bytes);
  const keys=[];
  for(let i=0;i<count;i++)if(player.keyAt(i)===i)keys.push(i);
  const meta={animation,width:player.width,height:player.height,fps,count,duration,levels,yaw,scale,
    format:Buffer.from(bytes.subarray(0,4)).toString(),keys,bytes:bytes.length,wasmOffset:offset};
  const poster=PNG.sync.write({width:480,height:352,data:Buffer.from(player.seek(0))});
  mkdirSync(dir);
  const put=(name,content)=>writeFileSync(join(dir,name),content,{flag:'wx'});
  put('motion.m3s',bytes);
  put('motion.wasm',data);
  put('poster.png',poster);
  put('motion.json',JSON.stringify(meta,null,2)+'\n');
  console.log(JSON.stringify(meta));
}
