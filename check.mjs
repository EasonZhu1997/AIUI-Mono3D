import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {transform as T} from './lib/matrix.js';
import {workBytes,loadMono3D} from './lib/mono3d.js';
const wasm=readFileSync(new URL('./assets/mono3d.wasm',import.meta.url));
// A scene can already own *all* of the imported memory. In the horse
// fixture, byte 10000 is inside the packed vertex stream of the tail.
const shared=new WebAssembly.Memory({initial:2,maximum:2});
const sceneBytes=new Uint8Array(shared.buffer);
sceneBytes.fill(0x5a);
const before=sceneBytes.slice();
await WebAssembly.instantiate(wasm,{env:{memory:shared}});
const changed=sceneBytes.findIndex((v,i)=>v!==before[i]);
assert.equal(changed,-1,'instantiation changed the scene at byte '+changed);
console.log('PASS. Instantiation preserves preloaded scene bytes.');

async function primitives(){
  const memory=new WebAssembly.Memory({initial:70,maximum:70}),ptr=65536,out=ptr+workBytes(2);
  const m=await loadMono3D(wasm,memory,ptr,out);
  const vertices=4096,indices=8192,desc={count:3,length:3,solid:0,indices,vertices};
  const point=(x,y)=>m.pixels[4*(x+y*480)+1];
  new Uint16Array(memory.buffer,indices,3).set([0,1,2]);
  const triangle=(d,g,x=0)=>{
    new Float32Array(memory.buffer,vertices,12).set([-.5,-.25,-d,g,.5,-.25,-d,g,0,.35,-d,g]);
    m.draw(desc,T(x,0,0),500);
  };
  for(const aa of [1,2]){
    for(const reverse of [true,false]){
      m.begin(aa);
      if(reverse){triangle(3,70);triangle(2,211);}else{triangle(2,211);triangle(3,70);}
      assert(m.finish()>10000);assert.equal(point(240,176),211);
      assert(point(240,164)>200&&point(38,167)===0);
    }
    m.begin(aa);triangle(-1,230);triangle(2,128,5);assert.equal(m.finish(),0);
    m.begin(aa);triangle(1,251,.48);assert(m.finish()>500);
    assert.equal(point(450,166),251);
    m.begin(aa);assert.equal(m.finish(),0);
  }

  // Projection overwrites XYZ. Restore both triangles before each draw.
  // Their centres are 200 pixels apart, so neither can hide the other.
  const face=x=>[x-.2,-.2,-2,180, x+.2,-.2,-2,180, x,.2,-2,180];
  const source=new Float32Array([...face(-.4),...face(.4)]);
  const front=[0,1,2],back=[0,2,1];
  for(const scale of [1,2]){
    function draw(order,solid){
      new Float32Array(memory.buffer,vertices,source.length).set(source);
      new Uint16Array(memory.buffer,indices,order.length).set(order);
      m.begin(scale);
      m.draw({vertices,indices,count:6,length:order.length,solid},T(),500);
      return m.finish();
    }
    for(const solid of [0,3]){
      for(const order of [front,back]){
        const visible=order===front||solid===0;
        const label=scale+'x winding '+order+' solid='+solid;
        assert.equal(draw(order,solid)>0,visible,label);
        assert.equal(point(140,176),visible?180:0,label);
      }
    }
    // solid counts indices. Only the first of these two back faces is closed.
    draw([...back,3,5,4],3);
    assert.equal(point(140,176),0,scale+'x closed prefix');
    assert.equal(point(340,176),180,scale+'x double-sided suffix');
  }
}
await primitives();
console.log('PASS. Mono3D depth, culling, viewport and samples.');

import {makeCube,bindCube} from './examples/cube.js';
import {Headset} from './lib/orientation.js';
const mod = new WebAssembly.Module(wasm);
assert.deepEqual(WebAssembly.Module.imports(mod),[{module:'env',name:'memory',kind:'memory'}]);
const origin = T();
const headset = new Headset();
// Feed deterministic samples without requesting hardware.
headset.recenter();
for (let i=0; i<8; ++i) headset.read([0,0,0,i%2?1:-1],i*45,1000+i*45);
assert(headset.lock(1320));
assert(headset.view(1320).every((x,i)=>x===origin[i]));
headset.read([0,.04,0,Math.sqrt(1-.04*.04)],360,1360);
const view = headset.view(1360);
assert(view && Math.abs(view[2])>.025);
assert.equal(headset.view(2260),null);
headset.stop();
for (const scale of [1,2]) {
  const draw = await makeCube(wasm,scale);
  const start = draw(0).slice();
  assert.equal(start.length,480*352*4);
  assert(start[(176*480+240)*4+1] > 0 && start[3] === 0);
  assert(!Buffer.from(start).equals(draw(1)));
  assert(!Buffer.from(start).equals(draw(0,view)));
  assert(Buffer.from(start).equals(draw(0,origin)));
  let frame;
  const target = {
    createImageData: (w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData: image=>{frame=image.data;}
  };
  const paint = await bindCube(target,wasm,scale);
  paint(0);
  assert(Buffer.from(frame).equals(start));
}
console.log('PASS. Cube, canvas transfer and simulated 3DoF rotation.');
