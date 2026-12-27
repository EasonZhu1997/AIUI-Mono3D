// Optional local file utility. Requires ffprobe on PATH; no network or upload.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function videoStats(times,start=0,end=Infinity){
  if(!Number.isFinite(start)||start<0||!(end>start))throw Error('invalid window');
  const t=times.filter(x=>Number.isFinite(x)&&x>=start&&x<end);
  if(t.length<2)throw Error('not enough timestamps');
  const gaps=[];
  for(let i=1;i<t.length;i++){
    if(t[i]<=t[i-1])throw Error('timestamps must increase');
    gaps.push((t[i]-t[i-1])*1000);
  }
  gaps.sort((a,b)=>a-b);
  const ms=q=>+gaps[Math.ceil(gaps.length*q)-1].toFixed(2);
  return {frames:t.length,fps:+((t.length-1)/(t.at(-1)-t[0])).toFixed(2),
    p50_ms:ms(.5),p95_ms:ms(.95),max_ms:ms(1)};
}
// Early Node 22 resolves the module URL but may keep a symlink in argv.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href;
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [file,first='0',last='Infinity']=process.argv.slice(2);
  if(!file||!existsSync(file))throw Error('node tools/video.mjs path/to/local.mp4 [from_s] [to_s]');
  const result=execFileSync('ffprobe',['-v','error','-protocol_whitelist','file',
    '-select_streams','v:0','-show_entries','frame=best_effort_timestamp_time',
    '-of','csv=p=0',resolve(file)],{encoding:'utf8',maxBuffer:64*1024*1024});
  const pts=result.trim().split(/\r?\n/).map(x=>parseFloat(x)).filter(Number.isFinite);
  console.log(JSON.stringify(videoStats(pts.map(x=>x-pts[0]),+first,+last)));
}
