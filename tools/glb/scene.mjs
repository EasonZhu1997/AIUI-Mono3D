// Build-time only. Three evaluates animation tracks, morphs and skinning.
// The same Mono3D kernel that runs on RG performs projection and depth tests.
import {readFileSync} from 'node:fs';
import {AnimationMixer,Box3,DataTexture,LoadingManager,Matrix4,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {PNG} from 'pngjs';
import jpeg from 'jpeg-js';
import {loadMono3D,pixelBytes,workBytes,focalFor} from '../../lib/mono3d.js';
import {transform} from '../../lib/matrix.js';

export async function loadModel(bytes){
  if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||
     bytes.length!==bytes.readUInt32LE(8))throw Error('expected a binary glTF 2.0 file');
  const manager=new LoadingManager();
  manager.setURLModifier(()=>{throw Error('external resources are disabled');});
  const loader=new GLTFLoader(manager);
  loader.register(parser=>({
    name:'Mono3D_Offline',
    beforeRoot(){
      const json=parser.json;
      if([...json.buffers,...(json.images||[])].some(x=>x.uri!=null))
        throw Error('embed all buffers and images in the GLB');
      if((json.extensionsRequired||[]).some(x=>!['KHR_materials_unlit','KHR_mesh_quantization'].includes(x)))
        throw Error('unsupported required extensions: '+json.extensionsRequired.join(', '));
    },
    async loadTexture(index){
      const def=parser.json.textures[index];
      const img=parser.json.images[def.source];
      const bytes=Buffer.from(await parser.getDependency('bufferView',img.bufferView));
      let raw;
      if(img.mimeType==='image/png'){
        if(bytes.readUInt32BE(16)*bytes.readUInt32BE(20)>16777216)throw Error('PNG exceeds 16 MP');
        // Some exporters include the GLB buffer view's zero padding after IEND.
        let end=bytes.length;
        while(end>bytes.length-3&&bytes[end-1]===0)end--;
        raw=PNG.sync.read(bytes.subarray(0,end));
      }else if(img.mimeType==='image/jpeg'){
        raw=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:16});
      }else throw Error('expected embedded PNG or JPEG');
      const texture=new DataTexture(raw.data,raw.width,raw.height);
      parser.associations.set(texture,{textures:index});
      return texture;
    }
  }));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
}

function materialValues(obj){
  const {color}=obj.material,{color:paint,position}=obj.geometry.attributes;
  const albedo=new Float32Array(position.count);
  for(let i=0;i<albedo.length;i++){
    let r=color.r,g=color.g,b=color.b;
    if(paint){r*=paint.getX(i);g*=paint.getY(i);b*=paint.getZ(i);}
    albedo[i]=.24+.76*Math.sqrt(Math.max(0,.213*r+.715*g+.072*b));
  }
  return albedo;
}

// Treat an untextured vertex-alpha mask as a single opaque white texel.
// The hot fragment loop then needs no map/no-map branch per sample.
const whiteTexel={width:1,height:1,data:Uint8Array.of(255,255,255,255)};
const constantUV={getX:()=>0,getY:()=>0};
export function surface(obj){
  const g=obj.geometry,count=g.attributes.position.count;
  const length=g.index?g.index.count:count;
  if(!count||!length||count>65536||length%3)throw Error('split input into triangle primitives of at most 65536 vertices');
  const indices=new Uint16Array(length);
  for(let i=0;i<length;i++){
    const v=g.index?g.index.getX(i):i;
    if(!Number.isInteger(v)||v<0||v>=count)throw Error('invalid triangle index');
    indices[i]=v;
  }
  const cut=obj.material.alphaTest||(obj.material.transparent ? .5 : 0);
  const alpha=cut&&g.attributes.color?.itemSize===4?g.attributes.color:null;
  const uv=(obj.material.map&&g.attributes.uv)||(alpha?constantUV:null);
  return {obj,indices,uv,alpha,cut,albedo:materialValues(obj),normals:new Float32Array(count*3),
    mesh:{count,length:uv?0:length,solid:0}};
}

// A face or a pair of glasses may be a single textured quad. Use the
// kernel's projection and shared reciprocal-depth buffer, then sample
// embedded colour/alpha per fragment on the build machine only.
function fragments({vertices:v,indices,uv,alpha,cut,obj},depth,plane,scale){
  const {width,height,data}=uv===constantUV?whiteTexel:obj.material.map.image;
  const threshold=cut?255*cut/obj.material.opacity:0;
  const stride=480*scale;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*4,b=indices[i+1]*4,c=indices[i+2]*4;
    const x=v[a],y=v[a+1],dx=v[b]-x,dy=v[b+1]-y,ex=v[c]-x,ey=v[c+1]-y;
    const det=dx*ey-dy*ex,za=v[a+2],zb=v[b+2],zc=v[c+2];
    if(Math.abs(det)<.001||Math.min(za,zb,zc)<=0)continue;
    const left=Math.max(0,Math.ceil(Math.min(x,v[b],v[c])));
    const right=Math.min(stride-1,Math.floor(Math.max(x,v[b],v[c])));
    const top=Math.max(0,Math.ceil(Math.min(y,v[b+1],v[c+1])));
    const bottom=Math.min(352*scale-1,Math.floor(Math.max(y,v[b+1],v[c+1])));
    const u0=uv.getX(a/4)*za,u1=uv.getX(b/4)*zb,u2=uv.getX(c/4)*zc;
    const v0=uv.getY(a/4)*za,v1=uv.getY(b/4)*zb,v2=uv.getY(c/4)*zc;
    const a0=alpha?alpha.getW(a/4):1;
    const da=alpha?zb*(alpha.getW(b/4)-a0):0,db=alpha?zc*(alpha.getW(c/4)-a0):0;
    // Each barycentric coordinate is affine along the row. Intersect its
    // three half-planes to skip wide empty corners. Round outwards with a
    // wider tolerance and keep the original per-pixel test and arithmetic.
    const dp=ey/det,dq=-dy/det,dr=(dy-ey)/det;
    for(let row=top;row<=bottom;row++){
      let start=left,stop=right;
      if(right-left>12){
        const p0=((left-x)*ey-(row-y)*ex)/det,q0=((row-y)*dx-(left-x)*dy)/det;
        const t0=left+(-.00009-p0)/dp,t1=left+(-.00009-q0)/dq,t2=left+(p0+q0-1.00009)/dr;
        if(dp>0)start=Math.max(start,t0);else if(dp<0)stop=Math.min(stop,t0);
        if(dq>0)start=Math.max(start,t1);else if(dq<0)stop=Math.min(stop,t1);
        if(dr>0)start=Math.max(start,t2);else if(dr<0)stop=Math.min(stop,t2);
        start=Math.floor(start);stop=Math.ceil(stop);
      }
      for(let col=start;col<=stop;col++){
        const p=((col-x)*ey-(row-y)*ex)/det,q=((row-y)*dx-(col-x)*dy)/det,r=1-p-q;
        if(Math.min(p,q,r)<-.00008)continue;
        const at=row*stride+col,z=r*za+p*zb+q*zc;
        if(z<=depth[at])continue;
        // A discarded fragment must leave the depth of any rear mesh intact.
        const u=Math.max(0,Math.min(width-1,Math.floor((r*u0+p*u1+q*u2)*width/z)));
        const t=Math.max(0,Math.min(height-1,Math.floor((r*v0+p*v1+q*v2)*height/z)));
        const k=(t*width+u)*4;
        if(data[k+3]<threshold||(alpha&&data[k+3]*(a0+(p*da+q*db)/z)<threshold))continue;
        const tone=(.213*data[k]+.715*data[k+1]+.072*data[k+2])/255;
        const light=r*v[a+3]+p*v[b+3]+q*v[c+3];
        const value=Math.min(255,Math.round(light*(.14+.86*tone)));
        depth[at]=z;
        plane[at]=scale===1?value<<8:value;
      }
    }
  }
}

// Accumulate area normals after skinning so lighting follows deformed limbs.
function shade({vertices:v,indices,albedo,normals}){
  normals.fill(0);
  for(let i=0;i<indices.length;i+=3){
    const a=4*indices[i],b=4*indices[i+1],c=4*indices[i+2];
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
    const u=v[c]-v[a],w=v[c+1]-v[a+1],t=v[c+2]-v[a+2];
    const nx=y*t-z*w,ny=z*u-x*t,nz=x*w-y*u;
    for(let k=i;k<i+3;k++){
      const p=3*indices[k];
      normals[p]+=nx;normals[p+1]+=ny;normals[p+2]+=nz;
    }
  }
  for(let i=0;i<albedo.length;i++){
    const a=i*3,x=normals[a],y=normals[a+1],z=normals[a+2];
    const light=Math.max(0,(-.43*x+.58*y+.69*z)/(Math.sqrt(x*x+y*y+z*z)||1));
    v[i*4+3]=Math.min(255,albedo[i]*(90+165*light));
  }
}

export async function createScene(model,{clip,fps,yaw,levels,scale}){
  const {scene,animations}=model,action=animations[clip];
  if(!action&&(animations.length||clip!==0))throw Error('unknown animation, see --list');
  const mixer=new AnimationMixer(scene);
  if(action)mixer.clipAction(action).play();
  const duration=action?action.duration:2;
  const count=Math.round(duration*fps);
  if(!Number.isFinite(duration)||count<1||count>65535)throw Error('invalid animation duration');
  const parts=[];
  scene.traverseVisible(obj=>{
    if(obj.isInstancedMesh||obj.isLine||obj.isPoints)throw Error('only triangle meshes are supported');
    if(obj.isMesh)parts.push(surface(obj));
  });
  if(!parts.length)throw Error('no visible mesh');
  let ptr=4096;
  for(const {mesh} of parts){
    mesh.vertices=ptr;ptr+=16*mesh.count;
    mesh.indices=ptr;ptr+=2*mesh.length;ptr+=ptr%4;
  }
  const out=ptr+workBytes(scale);
  const pages=Math.ceil((out+pixelBytes)/65536);
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages});
  const wasm=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url));
  const renderer=await loadMono3D(wasm,memory,ptr,out);
  for(const part of parts){
    const {mesh,indices}=part;
    part.vertices=new Float32Array(memory.buffer,mesh.vertices,mesh.count*4);
    if(mesh.length)new Uint16Array(memory.buffer,mesh.indices,mesh.length).set(indices);
  }
  const bounds=new Box3(),vertex=new Vector3(),rotation=new Matrix4(),world=new Matrix4();
  function pose(index,fit){
    // Exclude a duplicate loop endpoint. Keep the entire clip in a fixed
    // framing, even when the arms extend or a horse approaches the camera.
    mixer.setTime(index*duration/count);
    scene.updateMatrixWorld(true);
    rotation.makeRotationY(yaw*Math.PI/180+(action?0:2*Math.PI*index/count));
    for(const part of parts){
      const {obj,mesh,vertices}=part;
      world.multiplyMatrices(rotation,obj.matrixWorld);
      for(let i=0;i<mesh.count;i++){
        obj.getVertexPosition(i,vertex).applyMatrix4(world);
        if(fit)bounds.expandByPoint(vertex);
        else vertex.toArray(vertices,i*4);
      }
      if(!fit)shade(part);
    }
  }
  for(let i=0;i<count;i++)pose(i,true);
  const size=bounds.getSize(new Vector3()),center=bounds.getCenter(new Vector3());
  const k=1/Math.max(size.x,size.y,size.z);
  if(!Number.isFinite(k)||!Number.isFinite(center.length()))throw Error('invalid model bounds');
  const focal=focalFor(),distance=k*(size.z/2+focal*Math.max(size.x/436,size.y/308));
  const view=transform(-center.x*k,-center.y*k,-distance-center.z*k,0,0,0,k);
  const palette=Uint32Array.from({length:256},(_,i)=>{
    if(!i)return 0;
    const g=Math.round(255*Math.max(1,Math.round(i*levels/255))/levels);
    return 0xff000000|(Math.round(g*94/255)<<16)|(g<<8)|Math.round(g*64/255);
  });
  const pixels=new Uint32Array(memory.buffer,out,pixelBytes/4);
  const depth=new Float32Array(memory.buffer,ptr,480*352*scale*scale);
  const plane=scale===1?pixels:new Uint8Array(memory.buffer,ptr+depth.byteLength,depth.length);
  function draw(i){
    pose(i,false);
    renderer.begin(scale);
    for(const part of parts){
      if(part.obj.material.opacity<part.cut)continue;
      renderer.draw(part.mesh,view,focal);
      if(part.uv)fragments(part,depth,plane,scale);
    }
    renderer.finish();
    for(let j=0;j<pixels.length;j++)pixels[j]=palette[(pixels[j]>>>8)&255];
    return renderer.pixels;
  }
  return {draw,count,duration,animation:action?action.name:'turntable'};
}
