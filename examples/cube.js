// Self-contained mesh example. No model, network, sensors or application state.
import {workBytes, pixelBytes, focalFor, loadMono3D} from '../lib/mono3d.js';
import {transform, product} from '../lib/matrix.js';

// Each vertex uses four floats: x, y, z and green intensity.
const corners = [
  [-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1],
  [-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1]
];
const faces = [[0,1,2,3], [5,4,7,6], [1,5,6,2], [4,0,3,7], [3,2,6,7], [4,5,1,0]];
const green = [222,132,155,101,255,80];
const source = new Float32Array(24*4);
const indices = new Uint16Array(36);
for (let f = 0; f < 6; ++f) {
  const i = 4*f;
  for (let j = 0; j < 4; ++j) {
    const [x,y,z] = corners[faces[f][j]];
    source.set([x*.24, y*.24, z*.24, green[f]], (i+j)*4);
  }
  indices.set([i, i+1, i+2, i, i+2, i+3], 6*f);
}

// `box` is optional and only has an effect at 2x: clear only the rows the
// previous mesh touched and report the lit pixel rows for a banded upload.
export async function makeCube(bytes, scale = 1, {box = false} = {}) {
  if (scale !== 1 && scale !== 2) throw new RangeError('scale must be 1 or 2');
  const mesh = {vertices:4096, indices:8192, count:24, length:36, solid:36};
  const scratch = 65536;
  const out = scratch + workBytes(scale);
  const pages = Math.ceil((out + pixelBytes)/65536);
  const memory = new WebAssembly.Memory({initial:pages, maximum:pages});
  const renderer = await loadMono3D(bytes, memory, scratch, out);
  if (box) renderer.boxClear(true);
  let vertices, triangles;
  function bind(){
    if(vertices?.buffer===memory.buffer)return;
    vertices=new Float32Array(memory.buffer,mesh.vertices,source.length);
    triangles=new Uint16Array(memory.buffer,mesh.indices,indices.length);
  }
  const lens = focalFor();
  function draw(seconds = 0, camera = null) {
    const model = transform(0,0,-3, .37, .55+seconds*.60, -.11);
    bind();
    triangles.set(indices);
    vertices.set(source); // draw() projects the working vertices in place.
    renderer.begin(scale);
    renderer.draw(mesh, camera ? product(camera,model) : model, lens);
    renderer.finish();
    return renderer.pixels; // Reused by the next call. Copy to retain the frame.
  }
  draw.rows = () => renderer.litRows();
  draw.clears = () => ({bytes: renderer.fillBytes, full: renderer.fullClears});
  // The stock pass overwrites the vertices with the actual f32 projection.
  // Its triangle bounds never overshoot the projected extrema. At 2x all
  // four samples for every retained pixel must be inside the same band.
  draw.inside = inset => {
    if(!vertices?.byteLength)return false;
    for(let i=1;i<vertices.length;i+=4){
      const y=vertices[i]
      if(!(vertices[i+1]>0&&y>=inset*scale&&y<(352-inset)*scale))return false
    }
    return true
  }
  return draw;
}

// Call once with a 480 × 352 2D context, then call paint(seconds) per update.
export async function bindCube(ctx, bytes, scale = 1) {
  const draw = await makeCube(bytes, scale);
  const frame = ctx.createImageData(480,352);
  const dst = new Uint8Array(frame.data.buffer,frame.data.byteOffset,frame.data.byteLength);
  return (seconds = 0, camera = null) => {
    dst.set(draw(seconds,camera));
    ctx.putImageData(frame,0,0);
  };
}
