import * as T from 'three'
import { model } from './misa.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const $ = (s) => document.querySelector(s)
const gl = new T.WebGLRenderer({
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
  canvas: $('#preview'),
})
gl.setClearColor(0, 0)
const inGlasses = location.hash === '#green'
let rounded = false
const softness = { value: 0.58 }

let hero, faceObj
const scene = new T.Scene(),
  eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 12)
const pivot = new T.Group()
scene.add(pivot)
const mode = { value: 0 }
function shade(hero) {
  for (const obj of hero.parts) {
    const m = obj.material
    const shirt = /Sleeve|Tee/.test(obj.name)
    const face = obj.name === 'HairAndFace'
    const specs = /Temple|SquareGlasses|Bridge/.test(obj.name)
    const nose = obj.name === 'Nose'
    const tint = specs
      ? 0.12
      : shirt
        ? 1.33
        : face
          ? 1
          : nose
            ? 0.56
            : /Pants|Calf/.test(obj.name)
              ? 1.02
              : 0.95
    const style = new T.ShaderMaterial({
      uniforms: {
        softness,
        base: { value: m.color },
        picture: { value: m.map },
        useMap: { value: !!m.map },
        mode,
        em: { value: tint },
        face: { value: face },
        isNose: { value: nose },
      },
      side: m.side,
      vertexShader: `
   varying vec2 st; varying vec3 n; varying vec3 pos;
   void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);pos=p.xyz;
    n=normalMatrix*normal;st=uv;gl_Position=projectionMatrix*p;
   }`,
      fragmentShader: `
   uniform float softness; uniform vec3 base; uniform sampler2D picture;
   uniform bool useMap,face,isNose; uniform float mode,em;
   varying vec2 st; varying vec3 n; varying vec3 pos;
   void main(){
    vec4 pixel=useMap?texture2D(picture,st):vec4(base,1.);
    if(pixel.a<.48)discard;
    vec3 N=normalize(n); if(!gl_FrontFacing) N=-N;
    vec3 faceN=normalize(cross(dFdx(pos),dFdy(pos)));
    N=normalize(mix(N,faceN,softness*(face?.61:1.)));
    vec3 a=pow(pixel.rgb,vec3(.454545));
    float key=dot(N,normalize(vec3(-.53,.80,.72)));
    float sky=dot(N,vec3(0,1,0));
    float edge=1.-clamp(dot(N,vec3(0,0,1)),0.,1.);
    float side=pow(max(0.,dot(N,normalize(vec3(.9,.4,-.26)))),3.);
    float gloss=pow(max(0.,dot(N,normalize(vec3(-.33,.64,.70)))),14.);
    float bright=smoothstep(-.58,.95,key);
    float lig=.59+.51*bright;
    float skin=step(.57,a.r)*step(a.b+.092,a.r);
    float dark=1.-smoothstep(.06,.36,a.g);
    float rim=pow(edge,3.)*(.25+.75*smoothstep(-.72,.6,sky));
    float high=(.25*side+.36*rim+.051*gloss)*min(1.,em);
    vec3 color=a*lig*vec3(1.,.986,.993);
    color+=vec3(.014,.017,.036)*(1.-bright);
    color+=vec3(.015,.035,.048)*max(0.,sky)*dark;
    color+=mix(vec3(.48,.96,.94),vec3(1.,.87,.6),skin)*high;
    color+=vec3(.05,.031,.025)*skin*gloss;
    color+=vec3(.09,.117,.14)*dark*gloss;
    if(isNose) color=mix(color,vec3(.976,.648,.46),.57);
    if(mode>.5 && mode<1.5){
     float lum=dot(a,vec3(.26,.67,.07));
     float g=clamp((lum-.068)*1.19,0.,1.);
     g=mix(g,sqrt(g)*.9,min(1.,em)*.53)*(.54+.52*bright);
     g+=high*1.4+.056*max(0.,sky)*em;
     g*=mix(.31,1.,min(1.,em));g=clamp(.94*g,0.,1.);
     if(isNose)g=.77;
     // Simulate the green lens on a colour monitor. Keep the actual GLB single-channel.
     float power=pow(g,.995);
     float shine=pow(g,3.);
     color=vec3(.08*g+.60*shine, power, .45*g+.31*shine);
    }else if(mode>1.5){
     color=a*(.63+.34*smoothstep(-.01,.029,key)+.12*smoothstep(.79,.83,key));
     color+=vec3(.02,.04,.07)*dark+.46*high;
     if(isNose) color=mix(color,vec3(.976,.648,.46),.67);
    }
    gl_FragColor=vec4(clamp(color,0.,1.),1.);
   }`,
    })

    obj.material = style
  }
}
function level(fine) {
  rounded = fine
  softness.value = fine ? 0.1 : 0.53
  if (!hero) {
    hero = model()
    shade(hero)
    faceObj = hero.parts.find((x) => x.name === 'HairAndFace')
    pivot.add(hero.root)
  }
  document
    .querySelectorAll('[data-fine]')
    .forEach((b) => b.setAttribute('aria-pressed', Boolean(+b.dataset.fine) === fine))
}
level(rounded)
const target = new T.WebGLRenderTarget(2, 2, { samples: 4 })
target.depthTexture = new T.DepthTexture(2, 2)
const post = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const pitch = { value: new T.Vector2() }
post.add(
  new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { surface: { value: target.texture }, z: { value: target.depthTexture }, mode, px: pitch },
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
 varying vec2 v;
 uniform sampler2D surface,z;
 uniform float mode;
 uniform vec2 px;
 void main(){
  vec4 c=texture2D(surface,v);
  vec2 d=px*(mode>1.5?2.15:1.12);
  float za=texture2D(z,v).r;
  float zb=min(min(texture2D(z,v+d*vec2(1,0)).r,texture2D(z,v-d*vec2(1,0)).r),min(texture2D(z,v+d*vec2(0,1)).r,texture2D(z,v-d*vec2(0,1)).r));
  float e=smoothstep(.005,.013,za-zb);
  float border=smoothstep(.12,.21,za-zb);
  vec3 ink=vec3(.035,.067,.117);
  if(mode>1.5){c=mix(c,vec4(ink,1.),e*.96);}
  else if(mode>.5){c=mix(c,vec4(.27,.95,.54,1.),.83*border+.11*e);}
  else if(c.a>.7){c.rgb*=1.-.13*e;}
  gl_FragColor=c;
 }`,
    }),
  ),
)
const durations = { jog: 0.8, walk: 1.13, wave: 2.1, still: 3 }
let clock = 0.113,
  rotation = -0.3,
  action = 'still',
  turning = false,
  playing = true,
  drag = null
let last = performance.now(),
  manual = false

function draw(t, y, m, act, forceOpen = false) {
  mode.value = m
  const phase = t / durations[act]
  hero.pose(phase, act === 'still' ? 0 : 1, act, !forceOpen && (t + 0.63) % 3.29 < 0.105)
  faceObj.material.uniforms.picture.value = faceObj.material.map
  pivot.rotation.y = y
  gl.setRenderTarget(target)
  gl.render(scene, eye)
  gl.setRenderTarget(null)
  gl.render(post, camera)
}
function size() {
  const el = gl.domElement
  const w = el.clientWidth,
    h = el.clientHeight,
    ratio = Math.min(devicePixelRatio, 2)
  gl.setPixelRatio(ratio)
  gl.setSize(w, h, false)
  target.setSize(Math.round(w * ratio), Math.round(h * ratio))
  pitch.value.set(1 / w, 1 / h)
  const halfH = Math.max(1.043, (0.81 * h) / w)
  document.querySelector('.orbit').style.bottom = 50 - 45.5 / halfH + '%'
  eye.left = (-halfH * w) / h
  eye.right = -eye.left
  eye.top = halfH
  eye.bottom = -halfH
  eye.position.set(0, 1.32, 6)
  eye.lookAt(0, 0.914, 0)
  eye.updateProjectionMatrix()
  draw(clock, rotation, mode.value, action)
}
function loop(now) {
  const dt = Math.min(0.075, (now - last) * 0.001)
  last = now
  if (!manual && (playing || turning) && !document.hidden) {
    const wasOpen = (clock + 0.63) % 3.29 >= 0.105
    if (playing) clock += dt
    if (turning && !drag) rotation += dt * 0.67
    if (action === 'still' && !turning && wasOpen === (clock + 0.63) % 3.29 >= 0.105) {
      requestAnimationFrame(loop)
      return
    }
    draw(clock, rotation, mode.value, action)
  }
  requestAnimationFrame(loop)
}
function selectStyle(m) {
  document.body.dataset.style = String(m)
  document
    .querySelectorAll('[data-look]')
    .forEach((b) => b.setAttribute('aria-pressed', +b.dataset.look === m))
  mode.value = m
}
function pick(a) {
  action = a
  clock = 0.12
  document
    .querySelectorAll('[data-move]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.move === a))
}
function refresh() {
  manual = false
  draw(clock, rotation, mode.value, action)
}
function rot(x) {
  rotation += x
  refresh()
}
function play(x) {
  playing = x
  $('#play').setAttribute('aria-label', x ? '暂停' : '播放')
  $('#play').dataset.running = String(x)
  refresh()
}
function spin(x) {
  turning = x
  $('#spin').setAttribute('aria-pressed', String(x))
  refresh()
}
window.capture = (t, y, m = 0, act = 'jog', open = true) => {
  manual = true
  if (mode.value !== m) selectStyle(m)
  if (action !== act) pick(act)
  rotation = y
  clock = t
  draw(t, y, m, act, open)
}
document.querySelectorAll('[data-fine]').forEach(
  (b) =>
    (b.onclick = () => {
      level(!!+b.dataset.fine)
      refresh()
    }),
)
window.state = () => ({ action, playing, turning, rotation, clock, style: mode.value, triangles: hero.count })
document.querySelectorAll('[data-look]').forEach(
  (b) =>
    (b.onclick = () => {
      selectStyle(+b.dataset.look)
      refresh()
    }),
)
document.querySelectorAll('[data-move]').forEach(
  (b) =>
    (b.onclick = () => {
      pick(b.dataset.move)
      play(true)
    }),
)
$('#play').onclick = () => play(!playing)
$('#spin').onclick = () => spin(!turning)
$('#back').onclick = () => rot(-Math.PI / 4)
$('#forth').onclick = () => rot(Math.PI / 4)
$('#preview').onpointerdown = (e) => {
  e.target.setPointerCapture(e.pointerId)
  drag = [e.clientX, rotation]
  spin(false)
}
$('#preview').onpointermove = (e) => {
  if (drag) {
    rotation = drag[1] + (e.clientX - drag[0]) * 0.011
    refresh()
  }
}
$('#preview').onlostpointercapture = () => {
  drag = null
}
document.onkeydown = (e) => {
  if (e.key === 'ArrowLeft') rot(-Math.PI / 8)
  if (e.key === 'ArrowRight') rot(Math.PI / 8)
  if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
    e.preventDefault()
    play(!playing)
  }
}
window.addEventListener('resize', size)
selectStyle(inGlasses ? 1 : 0)
pick(action)
size()
requestAnimationFrame(loop)
window.exportMisa = async (mono = false) => {
  const who = model(mono)
  const clips = []
  for (const p of who.parts) if (!p.material.map) p.geometry.deleteAttribute('uv')
  for (const [act, name] of [
    ['jog', 'MisaJog'],
    ['walk', 'MisaWalk'],
    ['wave', 'MisaWave'],
  ]) {
    const tr = who.anim.map((node) => ({ node, time: [], rotation: [] }))
    const pos = []
    for (let k = 0; k <= 60; k++) {
      who.pose(k / 60, 1, act)
      // Preserve floor contact through quaternion interpolation between exported keys.
      pos.push(who.hips.position.x, who.hips.position.y + 0.00015, who.hips.position.z)
      tr.forEach((a) => {
        a.time.push((k / 60) * durations[act])
        a.rotation.push(...a.node.quaternion.toArray())
      })
    }
    clips.push(
      new T.AnimationClip(name, durations[act], [
        new T.VectorKeyframeTrack(who.hips.name + '.position', tr[0].time, pos),
        ...who.digits.map((d) => {
          const s = act === 'wave' ? 1 : 0.001
          return new T.VectorKeyframeTrack(d.name + '.scale', [0, durations[act]], [s, s, s, s, s, s])
        }),
        ...tr.map((a) => new T.QuaternionKeyframeTrack(a.node.name + '.quaternion', a.time, a.rotation)),
      ]),
    )
  }
  who.pose(0, 0, 'still')
  const buf = await new GLTFExporter().parseAsync(who.root, { binary: true, animations: clips })
  return Array.from(new Uint8Array(buf))
}
window.probe = () => {
  const table = []
  for (const act of ['jog', 'walk', 'wave']) {
    let top = -99,
      under = 99,
      low = 99,
      left = 99,
      right = -99,
      minhip = 99,
      maxhip = 0,
      values = []
    for (let k = 0; k <= 120; k++) {
      hero.pose(k / 120, 1, act)
      pivot.rotation.y = 0
      hero.root.updateWorldMatrix(true, true)
      const box = new T.Box3().setFromObject(hero.root, true)
      top = Math.max(top, box.max.y)
      under = Math.min(under, box.min.y)
      low = Math.min(low, box.max.y)
      minhip = Math.min(minhip, hero.hips.position.y)
      maxhip = Math.max(maxhip, hero.hips.position.y)
      left = Math.min(left, box.min.x)
      right = Math.max(right, box.max.x)
      if (k % 5 === 0 && k <= 60) values.push(+hero.hips.position.y.toFixed(3))
    }
    table.push({ act, top, under, low, left, right, minhip, maxhip, values })
  }
  return table
}
