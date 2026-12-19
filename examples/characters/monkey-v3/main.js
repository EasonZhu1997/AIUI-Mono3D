import { lowerBody } from './lower.js'
import { makeInker } from './comic.js'
import * as T from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
function model(mono) {
  const root = new T.Group()
  root.name = mono ? 'Mint' : 'Honey'
  const gold = mono ? '#28d568' : '#ffb518',
    milk = mono ? '#caffcf' : '#fff3da',
    ink = mono ? '#021409' : '#241c21',
    blush = mono ? '#54ad69' : '#ff9465'
  function tex(type) {
    let a = document.createElement('canvas')
    a.width = 1024
    a.height = 512
    let c = a.getContext('2d')
    c.translate(512, 256)
    function oval(x, y, w, h, col) {
      c.fillStyle = col
      c.beginPath()
      c.ellipse(x, y, w, h, 0, 0, 7)
      c.fill()
    }
    if (type === 'frame') {
      for (let i of [-1, 1]) {
        c.save()
        c.scale(i, 1)
        c.fillStyle = ink
        c.beginPath()
        c.moveTo(-5, -124)
        c.bezierCurveTo(74, -211, 320, -207, 485, -193)
        c.lineTo(485, -97)
        c.bezierCurveTo(412, -91, 487, 161, 302, 180)
        c.bezierCurveTo(26, 218, 64, 83, 12, -30)
        c.lineTo(-8, -30)
        c.closePath()
        c.fill()
        c.globalCompositeOperation = 'destination-out'
        c.beginPath()
        c.roundRect(89, -132, 292, 266, 94)
        c.fill()
        c.globalCompositeOperation = 'source-over'
        oval(437, -150, 12, 12, '#baac99')
        c.restore()
      }
    } else {
      c.fillStyle = gold
      c.fillRect(-512, -256, 1024, 512)
      if (type === 'belly') oval(0, 34, 147, 168, milk)
      if (type === 'ear') oval(0, 0, 120, 164, blush)
      if (type === 'face') {
        oval(0, 89, 89, 85, milk)
        for (let i of [-1, 1]) oval(i * 78, 28, 99, 112, milk)
        for (let i of [-1, 1]) {
          oval(i * 109, 81, 27, 13, blush)
          oval(i * 68, 36, 22, 34, ink)
          oval(i * 68 - 7, 22, 7, 9, 'white')
          oval(i * 75, -44, 22, 5, ink)
        }
        oval(0, 72, 15, 11, ink)
        c.strokeStyle = ink
        c.lineWidth = 6
        c.lineCap = 'round'
        c.beginPath()
        c.moveTo(-24, 102)
        c.quadraticCurveTo(0, 133, 24, 102)
        c.stroke()
      }
    }
    let t = new T.CanvasTexture(a)
    t.colorSpace = T.SRGBColorSpace
    return t
  }
  function group(parent, name, x = 0, y = 0, z = 0) {
    let g = new T.Group()
    g.name = name
    g.position.set(x, y, z)
    parent.add(g)
    return g
  }
  function add(p, name, g, col = gold) {
    if (typeof col === 'string') g.deleteAttribute('uv')
    let mat = new T.MeshStandardMaterial({
      ...(typeof col === 'string' ? { color: col } : { map: col }),
      roughness: 0.75,
      side: T.DoubleSide,
      alphaTest: 0.45,
    })
    let obj = new T.Mesh(g, mat)
    obj.name = name
    p.add(obj)
    return obj
  }
  function shape(p, name, n, rows, col) {
    let g = new T.BufferGeometry(),
      v = [],
      uv = [],
      idx = []
    for (let j = 0; j < rows.length; j++) {
      let [y, w, h, z = 0, x = 0] = rows[j]
      for (let i = 0; i <= n; i++) {
        let a = (i / n - 0.5) * Math.PI * 2
        v.push(x + w * Math.sin(a), y, z + h * Math.cos(a))
        uv.push(i / n, (y - rows.at(-1)[0]) / (rows[0][0] - rows.at(-1)[0]))
        let k = j * (n + 1) + i
        if (j && i) {
          if (j > 1) idx.push(k - n - 2, k - 1, k - n - 1)
          if (j < rows.length - 1) idx.push(k - 1, k, k - n - 1)
        }
      }
    }
    g.setIndex(idx)
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.computeVertexNormals()
    let norm = g.attributes.normal
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i <= n; i++) {
        let k = j * (n + 1) + i
        if (!j || j === rows.length - 1) norm.setXYZ(k, 0, j ? -1 : 1, 0)
        else if (!i || i === n) {
          let q = j * (n + 1)
          if (!i) {
            let v = new T.Vector3()
              .fromBufferAttribute(norm, q)
              .add(new T.Vector3().fromBufferAttribute(norm, q + n))
              .normalize()
            for (let h of [q, q + n]) norm.setXYZ(h, v.x, v.y, v.z)
          }
        }
      }
    return add(p, name, g, col)
  }
  function joint(parent, name, x = 0, y = 0, z = 0) {
    const bone = new T.Bone()
    bone.name = name
    bone.position.set(x, y, z)
    parent.add(bone)
    return bone
  }
  const body = joint(root, 'body'),
    head = group(body, 'head', 0, 0.505, 0)
  shape(
    head,
    'crown',
    12,
    [
      [0.476, 0, 0],
      [0.45, 0.068, 0.068],
      [0.346, 0.17, 0.158],
      [0.224, 0.324, 0.29],
      [0.05, 0.4, 0.36],
      [-0.13, 0.394, 0.345],
      [-0.274, 0.312, 0.263],
      [-0.366, 0, 0],
    ],
    tex('face'),
  )
  let visor = new T.PlaneGeometry(0.824, 0.448, 6, 1),
    pts = visor.attributes.position
  for (let j = 0; j < pts.count; j++) pts.setZ(j, 0.394 - 0.56 * pts.getX(j) ** 2)
  add(head, 'spectacles', visor, tex('frame')).position.y = -0.015
  const arms = [],
    legs = []
  for (let i of [-1, 1]) {
    let ear = group(head, 'ear' + i, 0.395 * i, -0.052, 0)
    shape(
      ear,
      'rim' + i,
      6,
      [
        [0.165, 0, 0],
        [0.108, 0.115, 0.074],
        [0, 0.16, 0.11],
        [-0.11, 0.115, 0.075],
        [-0.165, 0, 0],
      ],
      tex('ear'),
    )
    let temple = new T.PlaneGeometry(0.34, 0.072)
    let o = add(head, 'temple' + i, temple, ink)
    o.rotation.y = i * 1.5
    o.position.set(i * 0.385, 0.081, 0.156)
    let arm = group(body, 'arm' + i, i * 0.28, 0.14, 0)
    arms.push(arm)
    shape(arm, 'paw' + i, 5, [
      [0.055, 0, 0],
      [-0.055, 0.073, 0.09, 0, 0.051 * i],
      [-0.275, 0.089, 0.092, 0, 0.144 * i],
      [-0.346, 0.069, 0.074, 0.022, 0.154 * i],
      [-0.393, 0, 0, 0.022, 0.144 * i],
    ])
    let leg = joint(body, 'leg' + i, i * 0.162, -0.294, 0)
    legs.push(leg)
  }
  const tail = joint(body, 'tail', 0.305, -0.24, -0.143)
  lowerBody(root, body, legs, tail, tex('belly'))
  function pose(t, amp) {
    let s = Math.sin(t * Math.PI * 2) * amp
    body.rotation.y = -s * 0.12
    head.rotation.z = 0.065 * s
    tail.rotation.z = 0.092 * s
    tail.rotation.y = 0.075 * s
    arms.forEach((a, i) => {
      a.rotation.x = (i ? 1 : -1) * s * 0.96
      legs[i].rotation.x = (i ? -1 : 1) * s * 0.72
    })
  }
  let count = 0
  root.traverse((o) => {
    if (o.isMesh) count += o.geometry.index.count / 3
  })
  return { root, pose, count }
}
const models = [model(false), model(true)]
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(480, 352)
const scene = new T.Scene()
scene.background = new T.Color()
scene.add(new T.HemisphereLight(0xffffff, 0xffe5cc, 1.92))
for (const [x, y, z, k] of [
  [-3, 5, 4, 2],
  [3, 3, -4, 3],
]) {
  const light = new T.DirectionalLight(0xffffff, k)
  light.position.set(x, y, z)
  scene.add(light)
}
const cam = new T.OrthographicCamera(-1.18, 1.18, 0.865, -0.865, 0.1, 30)
cam.position.set(0, 0.21, 5)
cam.lookAt(0, 0.21, 0)
const renderInk = makeInker(renderer, cam)
const slider = document.querySelector('#slider'),
  play = document.querySelector('#play')
const buttons = [...document.querySelectorAll('[data-mode]')]
let mode = 'ink',
  live = true,
  phase = 0.128
const views = []
function layout() {
  views.length = 0
  const content = document.querySelector('main')
  content.replaceChildren()
  for (const [j, m] of models.entries()) {
    const block = document.createElement('section')
    content.append(block)
    block.innerHTML = '<h2>' + (j ? '单绿版' : '原色版') + '<span>' + m.count + ' 三角面</span></h2>'
    const labels =
      mode === 'compare'
        ? ['柔光 · 背面', '描边 · 背面', '柔光 · 跟练', '描边 · 跟练']
        : ['正面', '侧面', '背面', '跟练']
    for (const [i, title] of labels.entries()) {
      const el = document.createElement('article')
      block.append(el)
      el.innerHTML = '<canvas width=480 height=352></canvas><label>' + title + '</label>'
      views.push({
        m,
        j,
        i,
        c: el.firstChild.getContext('2d'),
        moving: mode === 'compare' ? i >= 2 : i === 3,
      })
    }
  }
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  draw(true)
}
function draw(all) {
  for (const { m, i, j, c, moving } of views) {
    if (!moving && !all) continue
    scene.background.set(j ? 0x020a07 : 0xfff8e8)
    scene.add(m.root)
    m.pose(phase, moving ? 1 : 0)
    m.root.rotation.y = moving
      ? (Number(slider.value) * Math.PI) / 180
      : mode === 'compare'
        ? Math.PI
        : (i * Math.PI) / 2
    if (mode === 'ink' || (mode === 'compare' && i % 2 === 1)) renderInk(scene, m.root, !!j)
    else renderer.render(scene, cam)
    c.drawImage(renderer.domElement, 0, 0)
    scene.remove(m.root)
  }
}
for (const button of buttons)
  button.onclick = () => {
    mode = button.dataset.mode
    layout()
  }
play.onclick = () => {
  live = !live
  play.textContent = live ? '暂停' : '继续'
}
slider.oninput = () => draw(false)
for (const b of document.querySelectorAll('[data-angle]'))
  b.onclick = () => {
    slider.value = b.dataset.angle
    draw(false)
  }
layout()
let last = performance.now()
function tick(now) {
  if (live && !document.hidden && now - last >= 1000 / 30 - 0.5) {
    phase = (phase + Math.min(0.1, (now - last) / 1000)) % 1
    draw(false)
    last = now
  } else if (!live || document.hidden) last = now
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
window.exportOne = async (i) => {
  const m = model(!!i)
  const tracks = []
  m.root.traverse((o) => {
    if (o.isBone || o.name === 'head' || o.name.startsWith('arm'))
      tracks.push({ target: o, times: [], values: [] })
  })
  for (let j = 0; j <= 30; j++) {
    m.pose(j / 30, 1)
    for (const { target, times, values } of tracks) {
      times.push(j / 30)
      values.push(...target.quaternion.toArray())
    }
  }
  m.pose(0, 0)
  const clip = new T.AnimationClip(
    'KneeLift',
    1,
    tracks.map(
      ({ target, times, values }) =>
        new T.QuaternionKeyframeTrack(target.name + '.quaternion', times, values),
    ),
  )
  const glbScene = new T.Scene()
  glbScene.add(...m.root.children.slice())
  const buf = await new GLTFExporter().parseAsync(glbScene, { binary: true, animations: [clip] })
  return Array.from(new Uint8Array(buf))
}
