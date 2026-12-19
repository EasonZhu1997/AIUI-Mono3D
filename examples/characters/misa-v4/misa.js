import * as T from 'three'
const TAU = 2 * Math.PI
export function model(mono = false) {
  const root = new T.Group()
  root.name = 'MisaRetro'
  const skin = '#ffca99'
  const parts = [],
    anim = []
  function joint(p, name, x, y, z) {
    const g = new T.Group()
    g.name = name
    g.position.set(x, y, z)
    p.add(g)
    anim.push(g)
    return g
  }
  // Apply the chosen palette to drawing commands before the material is painted.
  function pigment(hex) {
    if (!mono || typeof hex !== 'string') return hex
    let c,
      opacity = 1
    if (hex.startsWith('#') && hex.length === 7) c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    else if (hex.startsWith('rgba(')) {
      c = hex.slice(5, -1).split(',').map(Number)
      opacity = c[3]
    } else return hex
    const l = (0.26 * c[0] + 0.67 * c[1] + 0.07 * c[2]) / 255
    const g = Math.max(0, Math.min(1, (l - 0.068) * 1.19))
    const G = Math.round(255 * (0.48 * g + 0.52 * Math.sqrt(g)))
    return opacity === 1
      ? '#00' + G.toString(16).padStart(2, '0') + '00'
      : 'rgba(0,' + G + ',0,' + opacity + ')'
  }
  function material(base, cut = false) {
    return new T.MeshStandardMaterial({
      ...(typeof base === 'string' ? { color: pigment(base) } : { map: base }),
      roughness: 0.91,
      metalness: 0,
      alphaTest: cut ? 0.48 : 0,
      side: cut ? T.DoubleSide : T.FrontSide,
    })
  }
  function texture(w, h, draw) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const raw = c.getContext('2d')
    const t = mono
      ? new Proxy(raw, {
          set(o, k, v) {
            o[k] = k === 'fillStyle' || k === 'strokeStyle' ? pigment(v) : v
            return true
          },
          get(o, k) {
            if (k === 'createLinearGradient' || k === 'createRadialGradient')
              return (...args) => {
                const g = o[k](...args),
                  stop = g.addColorStop.bind(g)
                g.addColorStop = (p, col) => stop(p, pigment(col))
                return g
              }
            return typeof o[k] === 'function' ? o[k].bind(o) : o[k]
          },
        })
      : raw
    t.lineCap = 'round'
    t.lineJoin = 'round'
    function oval(x, y, w, h, color, a = 0) {
      t.fillStyle = color
      t.beginPath()
      t.ellipse(x, y, w, h, a, 0, TAU)
      t.fill()
    }
    function shape(color, s) {
      t.fillStyle = color
      t.fill(new Path2D(s))
    }
    function pen(color, width, s) {
      t.strokeStyle = color
      t.lineWidth = width
      t.stroke(new Path2D(s))
    }
    draw(t, oval, shape, pen)
    const tex = new T.CanvasTexture(c)
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }
  const faceMap = (shut = 0) =>
    texture(1024, 512, (c, o, fill, line) => {
      function grad(y, ed, stops) {
        let g = c.createLinearGradient(0, y, 0, ed)
        for (const [p, col] of stops) g.addColorStop(p, col)
        return g
      }
      c.fillStyle = grad(0, 512, [
        [0, '#2b3545'],
        [0.19, '#121b2d'],
        [0.51, '#0c1220'],
        [1, '#080c15'],
      ])
      c.fillRect(0, 0, 1024, 512)
      const patch =
        'M277 289L305 293L311 253C316 218 345 153 394 143Q473 119 528 119Q562 117 592 131Q650 125 673 178L694 238L708 289L745 283L775 309L777 356C761 394 744 436 714 486L710 526L310 526L287 477L254 383L250 319Z'
      fill(
        grad(118, 512, [
          [0, '#e69361'],
          [0.137, '#ffd2a4'],
          [0.36, '#ffdfbb'],
          [0.75, '#ffc599'],
          [1, '#df895e'],
        ]),
        patch,
      )
      for (const s of [-1, 1]) {
        c.save()
        c.translate(512, 0)
        c.scale(s, 1)
        let blush = c.createRadialGradient(119, 338, 1, 119, 338, 62)
        blush.addColorStop(0, 'rgba(252,104,80,.51)')
        blush.addColorStop(1, 'rgba(255,114,70,0)')
        o(119, 338, 63, 32, blush)
        line('#ffe2c3', 2.4, 'M108 335l5 -4M119 337l5 -4')
        // Short stubble and clean sideburn.
        fill('#222333', 'M192 226L223 235L219 304L197 329L195 290L187 262Z')
        fill('#b87c61', 'M200 322Q192 421 124 462Q76 494 -2 489L-2 512L52 512Q210 455 205 325Z')
        for (let k = 0; k < 28; k++) {
          const a = (k / 28) * 1.56,
            x = 196 * Math.sin(a),
            y = 310 + 184 * Math.cos(a)
          line(k % 3 ? '#715045' : '#916049', 3.5, 'M' + x + ' ' + (y - 2 - (k % 4) * 2.2) + 'l2.3 5.7')
        }
        // Curved brow, broad iris and asymmetric catchlights.
        fill('#171821', 'M32 181Q75 159 101 174Q116 180 117 193Q91 181 72 183Q57 183 40 190Q25 193 32 181')
        if (!shut) {
          o(73, 282, 35, 42, '#68332b')
          o(73, 287, 35, 39, '#fff6e9')
          o(71, 283, 26.5, 34, '#151b26')
          o(
            71,
            287,
            24,
            29,
            grad(265, 314, [
              [0, '#1c1a1e'],
              [1, '#9d5a29'],
            ]),
          )
          o(70, 280, 19, 27, '#0f151d')
          o(71 - s * 9, 269, 7.5, 8.5, '#ffffff')
          o(71 + s * 10, 298, 3.7, 4.2, '#ffe5b6')
          line('#16111a', 5.5, 'M39 268Q63 225 107 262')
        } else line('#241c25', 7, 'M42 294 Q64 268 99 289')
        fill('#8e5b49', 'M5 370Q38 360 56 382Q28 374 6 377Z')
        c.restore()
      }
      fill('#632d2a', 'M461 389Q516 402 566 382Q556 423 520 423Q482 424 461 389Z')
      fill('#fff7ed', 'M470 393Q508 403 557 388L551 397Q512 411 478 401Z')
      fill('#e78475', 'M497 416 Q519 404 540 416Q518 428 497 416')
      line('#bd7459', 3, 'M499 441Q514 446 531 440')
      o(512, 357, 11, 4, '#e28965')
      fill(
        '#513d38',
        'M466 487L471 470L488 482L492 463L504 473L509 454L524 471L534 461L537 477L550 469L557 484Q519 514 466 487Z',
      )
      for (let j = 0; j < 17; j++)
        line(
          j % 3 ? '#453636' : '#75594e',
          3.4,
          'M' + (470 + j * 5.2) + ' ' + (489 + (j % 3) * 2) + 'l1 -' + (17 + (j % 4) * 2.3),
        )
    })
  const face = faceMap(),
    shut = faceMap(1)
  const ear = texture(128, 64, (c, o) => {
    c.fillStyle = '#ffbd8e'
    c.fillRect(0, 0, 128, 64)
    o(65, 32, 18, 21, '#f29266')
    o(64, 33, 13, 15, '#d87052')
    o(54, 41, 10, 10, '#ffad7c')
  })
  const outfit = texture(512, 256, (c, o, fill, line) => {
    const fabric = c.createLinearGradient(0, 0, 0, 256)
    fabric.addColorStop(0, '#111d2a')
    fabric.addColorStop(0.42, '#1b3452')
    fabric.addColorStop(1, '#1a2a36')
    c.fillStyle = fabric
    c.fillRect(0, 0, 512, 256)
    line('#09151e', 15, 'M0 10Q68 9 144 2Q249 110 368 1Q432 11 512 10')
    line('#406171', 4, 'M139 8Q245 128 376 5')
    line('#0c1924', 8, 'M0 247L512 247')
    for (const i of [0, 1]) {
      c.save()
      c.translate(i ? 512 : 0, 0)
      c.scale(i ? -1 : 1, 1)
      fill('#15212b', 'M130 47L170 138L160 199L138 256H99L98 67Z')
      line('#56efbd', 4, 'M138 173L126 225')
      c.restore()
    }
    fill('#193142', 'M168 249L346 131L303 192L232 249Z')
    fill('#0c7d77', 'M219 249L340 163L300 215L249 249Z')
    fill('#4ae9bd', 'M318 227L336 210L304 249L291 249Z')
    for (const x of [0, 512]) {
      c.save()
      c.translate(x, 0)
      fill('#174760', 'M-108 55L-45 78L-6 115L-52 96Z M108 55L45 78L6 115L52 96Z')
      line('#28c9b5', 3, 'M-74 63L-41 76l31 25 M74 63L41 76L10 101')
      fill('#acefdc', 'M-16 28H2Q18 28 12 39Q11 43 4 43L10 52H2L-4 42H-8L-10 52H-19L-16 36H4Q6 36 6 33H-16Z')
      c.restore()
    }
    c.save()
    c.translate(256, 127)
    c.scale(1.12, 1.55)
    fill(
      '#dfffe8',
      'M-18 -21H1Q23 -21 18 -5Q17 4 7 6L16 21H4L-5 5L-9 5L-12 21H-24L-19 -7H5Q9 -7 9 -12L-19 -12Z',
    )
    c.restore()
  })
  const trousers = (s) =>
    texture(256, 128, (c, o, fill, line) => {
      c.fillStyle = '#16263c'
      c.fillRect(0, 0, 256, 128)
      c.fillStyle = '#0c172b'
      c.fillRect(0, 92, 256, 36)
      const x = s === 1 ? 192 : 64
      fill('#294058', 'M' + (x - 16) + ' 0h32l-3 106h-26Z')
      line('#39d7b4', 5, 'M' + x + ' 10l-4 89')
      line('#e9f4d8', 3, 'M' + (x - 11) + ' 90l20 -22')
    })
  const sleeveTex = texture(256, 128, (c, o, fill, line) => {
    c.fillStyle = '#183149'
    c.fillRect(0, 0, 256, 128)
    c.fillStyle = '#0d182c'
    c.fillRect(0, 90, 256, 38)
    c.fillStyle = '#2bdeb6'
    c.fillRect(0, 102, 256, 9)
    for (const x of [64, 192]) {
      fill('#15867e', 'M' + (x - 31) + ' 0h62l-8 67l-22 19l-24 -19Z')
      line('#61fbd7', 5, 'M' + (x - 15) + ' 43h31m-28 12h24')
    }
  })
  const shoes = texture(384, 160, (c, o, fill, line) => {
    c.fillStyle = '#172c44'
    c.fillRect(0, 0, 384, 160)
    for (const s of [0, 1]) {
      c.save()
      c.translate(s ? 384 : 0, 0)
      c.scale(s ? -1 : 1, 1)
      fill('#0a192b', 'M0 0H91L124 52L170 109L193 109V160H0Z')
      fill('#236270', 'M86 6L138 43L172 108L116 75L66 31Z')
      fill('#1ed5af', 'M0 29L52 16L89 81L143 86L162 123L88 126L38 86L0 89Z')
      fill('#8df6cd', 'M60 113L116 58L142 52L100 110L76 125Z')
      fill('#27beab', 'M94 143L140 117L193 127V160H121Z')
      fill('#ff8e39', 'M29 104L65 113L76 132L38 128Z')
      c.restore()
    }
  })
  function add(p, name, pts, uv, tri, mat) {
    let g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    g.setIndex(tri)
    g.computeVertexNormals()
    let obj = new T.Mesh(g, mat)
    obj.name = name
    p.add(obj)
    parts.push(obj)
    return obj
  }
  // Tapered ring meshes keep a small, deliberate polygon silhouette.
  function form(parent, name, n, rows, col, cap0 = true, cap1 = true, expo = 1) {
    const xyz = [],
      uv = [],
      ind = [],
      stride = n + 1
    const curve = (u) => Math.sign(u) * Math.pow(Math.abs(u), expo)
    for (let k = 0; k < rows.length; k++) {
      const [y, w, z, r = z] = rows[k]
      for (let i = 0; i <= n; i++) {
        const t = (i / n - 0.5) * TAU
        xyz.push(w * curve(Math.sin(t)), y, (z - r) / 2 + ((z + r) / 2) * curve(Math.cos(t)))
        uv.push(i / n, (y - rows[0][0]) / (rows.at(-1)[0] - rows[0][0]))
        if (k && i) {
          let m = k * stride + i
          ind.push(m - stride - 1, m - stride, m - 1, m - 1, m - stride, m)
        }
      }
    }
    for (let i = 1; i < n - 1; i++) {
      const last = stride * (rows.length - 1)
      if (cap0) ind.push(0, i + 1, i)
      if (cap1) ind.push(last, last + i, last + i + 1)
    }
    const obj = add(parent, name, xyz, uv, ind, material(col))
    const no = obj.geometry.attributes.normal
    for (let k = 0; k < rows.length; k++) {
      let i = k * stride
      let v = new T.Vector3()
        .fromBufferAttribute(no, i)
        .add(new T.Vector3().fromBufferAttribute(no, i + n))
        .normalize()
      no.setXYZ(i, v.x, v.y, v.z)
      no.setXYZ(i + n, v.x, v.y, v.z)
    }
    return obj
  }
  // Sweep a flattened cross-section along a ribbon of hair or clothing.
  function lock(parent, name, col, n, seq, axis = [0, 0, 1]) {
    let xyz = [],
      uv = [],
      tri = []
    const guide = new T.Vector3(...axis)
    for (let j = 0; j < seq.length; j++) {
      const [x, y, z, w, h = w] = seq[j]
      const tangent = new T.Vector3(...seq[Math.min(seq.length - 1, j + 1)])
        .sub(new T.Vector3(...seq[Math.max(0, j - 1)]))
        .normalize()
      const up = new T.Vector3().crossVectors(guide, tangent).normalize(),
        out = new T.Vector3().crossVectors(tangent, up).normalize()
      for (let i = 0; i < n; i++) {
        const a = (TAU * i) / n
        const pt = new T.Vector3(x, y, z)
          .addScaledVector(up, w * Math.cos(a))
          .addScaledVector(out, h * Math.sin(a))
        xyz.push(pt.x, pt.y, pt.z)
        uv.push(i / n, j / (seq.length - 1))
        if (j) {
          const p = j * n + i,
            q = j * n + ((i + 1) % n)
          tri.push(p - n, q - n, p, p, q - n, q)
        }
      }
    }
    const last = n * (seq.length - 1)
    for (let i = 1; i < n - 1; i++) tri.push(0, i + 1, i, last, last + i, last + i + 1)
    return add(parent, name, xyz, uv, tri, material(col))
  }
  function box(parent, name, col, size, pos) {
    const part = new T.Mesh(new T.BoxGeometry(...size), material(col))
    part.name = name
    part.position.set(...pos)
    parts.push(part)
    parent.add(part)
    return part
  }
  const hips = joint(root, 'Pelvis', 0, 0.54, 0)
  const torso = joint(hips, 'Thorax', 0, 0, 0)
  form(
    torso,
    'TrackTee',
    12,
    [
      [-0.059, 0.216, 0.168],
      [-0.031, 0.237, 0.185],
      [0.081, 0.233, 0.191],
      [0.223, 0.245, 0.185],
      [0.302, 0.253, 0.163],
      [0.361, 0.165, 0.138],
      [0.383, 0.122, 0.11],
    ],
    outfit,
    true,
    true,
    0.86,
  )
  form(
    torso,
    'Neck',
    8,
    [
      [0.342, 0.104, 0.095],
      [0.407, 0.096, 0.091],
      [0.496, 0.109, 0.098],
    ],
    skin,
    false,
    false,
  )
  form(
    torso,
    'RibbedCollar',
    10,
    [
      [0.351, 0.149, 0.147],
      [0.383, 0.144, 0.135],
      [0.395, 0.119, 0.111],
    ],
    '#111e30',
    false,
    false,
    0.9,
  )
  form(
    torso,
    'CollarTrim',
    10,
    [
      [0.366, 0.149, 0.144],
      [0.375, 0.148, 0.14],
    ],
    '#33d6b9',
    false,
    false,
    0.9,
  )
  const head = joint(torso, 'Head', 0, 0.787, 0.005)
  head.scale.set(1.135, 1.092, 1.126)
  form(
    head,
    'HairAndFace',
    16,
    [
      [-0.323, 0.091, 0.211, -0.01],
      [-0.301, 0.176, 0.275, 0.138],
      [-0.25, 0.253, 0.312, 0.215],
      [-0.17, 0.312, 0.34, 0.28],
      [-0.064, 0.341, 0.347, 0.342],
      [0.056, 0.345, 0.349, 0.36],
      [0.168, 0.34, 0.326, 0.347],
      [0.255, 0.304, 0.282, 0.305],
      [0.321, 0.231, 0.212, 0.244],
      [0.353, 0.126, 0.098, 0.12],
    ],
    face,
    true,
    true,
    0.93,
  )
  // Short cut with an open forehead, a raised side part and a cropped nape.
  const cap = [],
    capTris = [],
    capUv = [],
    slices = 20
  for (let row = 0; row < 7; row++) {
    for (let i = 0; i < slices; i++) {
      const a = TAU * (i / slices - 0.5),
        c = Math.cos(a),
        s = Math.sin(a)
      const edge = [0.203, 0.195, 0.182, 0.127, 0.027, 0.01, -0.049, -0.126, -0.17, -0.186, -0.194][
        Math.abs(i - 10)
      ]
      const rear = (1 - c) * 0.5
      const y0 = edge + 0.011 * s,
        y2 = 0.242 + 0.018 * s - 0.179 * rear
      const y = [
        y0,
        (y0 + y2) * 0.5,
        y2,
        0.31 + 0.015 * s - 0.113 * rear,
        0.369 + 0.012 * s - 0.063 * rear,
        0.402 - 0.032 * rear,
        0.413,
      ][row]
      const w = [0.356 - 0.06 * Math.max(0, -c) ** 2, 0.369 - 0.007 * rear, 0.355, 0.32, 0.228, 0.152, 0.071][
        row
      ]
      const d = [
        c > 0 ? 0.34 : 0.35 - 0.1 * c * c,
        c > 0 ? 0.355 : 0.35,
        c > 0 ? 0.344 : 0.372,
        c > 0 ? 0.29 : 0.336,
        c > 0 ? 0.216 : 0.26,
        c > 0 ? 0.165 : 0.168,
        0.09,
      ][row]
      cap.push(
        Math.sign(s) * Math.abs(s) ** 0.904 * w + (0.012 * row) / 6,
        y,
        Math.sign(c) * Math.abs(c) ** 0.908 * d - 0.019,
      )
      capUv.push(i / slices, row / 6)
      let p = row * slices + i,
        q = row * slices + ((i + 1) % slices)
      if (row) capTris.push(p - slices, q - slices, p, p, q - slices, q)
    }
  }
  for (let i = 1; i < slices - 1; i++) capTris.push(120, 120 + i, 121 + i)
  for (let i = 0; i < slices; i++) {
    const [x, y, z] = cap.slice(i * 3, i * 3 + 3)
    cap.push(x * 0.9, y - 0.011, z * 0.89)
    capUv.push(i / slices, 0)
    const j = (i + 1) % slices
    capTris.push(i, 140 + i, j, j, 140 + i, 140 + j)
  }
  add(head, 'HairCap', cap, capUv, capTris, material('#111a2a'))
  lock(head, 'Quiff', '#172339', 7, [
    [-0.333, 0.086, 0.12, 0.018, 0.012],
    [-0.288, 0.202, 0.23, 0.057, 0.057],
    [-0.181, 0.26, 0.304, 0.085, 0.062],
    [-0.021, 0.302, 0.308, 0.099, 0.064],
    [0.115, 0.351, 0.245, 0.094, 0.078],
    [0.19, 0.386, 0.139, 0.051, 0.068],
    [0.22, 0.37, 0.022, 0.008, 0.013],
  ])
  lock(head, 'Crest', '#1b293e', 6, [
    [-0.332, 0.162, 0.11, 0.013],
    [-0.267, 0.29, 0.154, 0.061, 0.079],
    [-0.137, 0.36, 0.184, 0.077, 0.085],
    [0.008, 0.4, 0.136, 0.058, 0.09],
    [0.079, 0.431, 0.034, 0.017, 0.05],
    [0.067, 0.439, -0.033, 0.004, 0.009],
  ])
  lock(head, 'Sweep', '#162235', 6, [
    [-0.331, 0.128, -0.008, 0.008],
    [-0.292, 0.26, 0.023, 0.049, 0.097],
    [-0.197, 0.355, 0.054, 0.061, 0.095],
    [-0.074, 0.389, 0.01, 0.05, 0.082],
    [0.02, 0.426, -0.06, 0.008, 0.015],
  ])
  lock(head, 'Part', '#162033', 7, [
    [0.343, 0.066, 0.117, 0.012],
    [0.314, 0.18, 0.153, 0.044, 0.05],
    [0.255, 0.258, 0.199, 0.07, 0.077],
    [0.186, 0.287, 0.25, 0.059, 0.064],
    [0.12, 0.278, 0.28, 0.042, 0.044],
    [0.083, 0.237, 0.313, 0.009, 0.009],
  ])
  lock(head, 'Comb', '#1c293e', 6, [
    [0.345, 0.137, 0.047, 0.018],
    [0.291, 0.275, 0.099, 0.045, 0.065],
    [0.227, 0.329, 0.147, 0.055, 0.066],
    [0.181, 0.366, 0.157, 0.041, 0.053],
    [0.157, 0.379, 0.145, 0.005],
  ])
  for (const s of [-1, 1]) {
    const o = form(
      head,
      'Ear' + s,
      8,
      [
        [-0.078, 0.031, 0.027],
        [-0.051, 0.064, 0.049],
        [0.016, 0.082, 0.059],
        [0.068, 0.057, 0.045],
        [0.082, 0.024, 0.02],
      ],
      ear,
    )
    o.position.set(s * 0.334, -0.057, 0.061)
    o.rotation.y = s * 0.6
  }
  const nose = form(
    head,
    'Nose',
    8,
    [
      [-0.124, 0.016, 0.012],
      [-0.108, 0.032, 0.032],
      [-0.09, 0.034, 0.036],
      [-0.068, 0.027, 0.032],
      [-0.041, 0.015, 0.015],
    ],
    '#ffc193',
  )
  nose.position.z = 0.343
  // Real hollow, bevelled frames. Each lens sits on the face curvature.
  const frame = '#0b121e'
  for (const side of [-1, 1]) {
    const pts = [],
      uv = [],
      idx = [],
      loops = 16
    const warp = (a) => Math.sign(a) * Math.pow(Math.abs(a), 0.65)
    const profiles = [
      [0.122, 0.093, 0.004],
      [0.121, 0.092, 0.024],
      [0.114, 0.085, 0.031],
      [0.098, 0.071, 0.03],
      [0.093, 0.067, 0.022],
      [0.093, 0.067, 0.002],
    ]
    const bend = (x) => 0.364 - 0.95 * x * x
    for (let band = 0; band < profiles.length; band++) {
      let [w, h, z] = profiles[band]
      for (let i = 0; i < loops; i++) {
        let a = (TAU * i) / loops,
          sn = warp(Math.sin(a)),
          cs = warp(Math.cos(a))
        let x = side * 0.146 + w * cs * (1 + 0.101 * sn)
        pts.push(x, -0.01 + h * sn + 0.01 * (x * side - 0.14), bend(x) + z)
        uv.push(i / loops, band / 6)
        const j = band * loops + i,
          l = band * loops + ((i + 1) % loops),
          v = ((band + 1) % profiles.length) * loops
        idx.push(j, l, v + i, l, v + ((i + 1) % loops), v + i)
      }
    }
    add(head, 'SquareGlasses' + side, pts, uv, idx, material(frame))
    lock(
      head,
      'Temple' + side,
      frame,
      6,
      [
        [0.246 * side, 0.045, 0.315, 0.027, 0.021],
        [0.285 * side, 0.045, 0.287, 0.029, 0.022],
        [0.346 * side, 0.038, 0.147, 0.022, 0.018],
        [0.36 * side, 0.03, 0.015, 0.018, 0.012],
        [0.35 * side, -0.022, -0.027, 0.009, 0.008],
      ],
      [0, 1, 0],
    )
    const trim = box(head, 'Hinge' + side, '#a6d7d5', [0.021, 0.009, 0.007], [side * 0.253, 0.057, 0.334])
    trim.rotation.y = side * 0.5
    lock(
      head,
      'TempleInset' + side,
      '#51d9ba',
      4,
      [
        [0.304 * side, 0.058, 0.278, 0.003],
        [0.34 * side, 0.056, 0.208, 0.004],
        [0.354 * side, 0.052, 0.178, 0.002],
      ],
      [0, 1, 0],
    )
  }
  lock(head, 'Bridge', frame, 8, [
    [-0.049, 0.021, 0.38, 0.021, 0.014],
    [0, 0.032, 0.379, 0.017, 0.014],
    [0.049, 0.021, 0.38, 0.021, 0.014],
  ])
  const legs = [],
    arms = [],
    digits = []
  for (const s of [-1, 1]) {
    const a = joint(torso, 'Shoulder' + s, s * 0.235, 0.283, 0),
      b = joint(a, 'Elbow' + s, 0, -0.184, 0)
    form(
      a,
      'Sleeve' + s,
      8,
      [
        [-0.173, 0.086, 0.093],
        [-0.144, 0.094, 0.101],
        [-0.024, 0.111, 0.119],
        [0.043, 0.092, 0.093],
        [0.075, 0.05, 0.05],
      ],
      sleeveTex,
    )
    form(
      b,
      'Arm' + s,
      8,
      [
        [-0.179, 0.058, 0.06],
        [-0.091, 0.072, 0.074],
        [-0.02, 0.082, 0.082],
        [0.042, 0.068, 0.069],
        [0.056, 0.056, 0.06],
      ],
      '#ffbe8d',
    )
    if (s === 1) {
      form(
        b,
        'WatchBand',
        8,
        [
          [-0.165, 0.067, 0.074],
          [-0.113, 0.074, 0.079],
        ],
        '#0f182b',
        false,
        false,
      )
      const watch = form(
        b,
        'Watch',
        10,
        [
          [-0.01, 0.047, 0.046],
          [0.001, 0.049, 0.047],
          [0.012, 0.041, 0.039],
        ],
        '#182e43',
      )
      watch.position.set(0.04, -0.137, 0.055)
      watch.rotation.order = 'YXZ'
      watch.rotation.set(Math.PI / 2, 0.67, 0)
      form(
        watch,
        'WatchBezel',
        12,
        [
          [0.011, 0.041, 0.039],
          [0.014, 0.04, 0.038],
        ],
        '#7af4d9',
      )
      form(
        watch,
        'WatchFace',
        12,
        [
          [0.014, 0.036, 0.035],
          [0.016, 0.035, 0.034],
        ],
        '#0e1e28',
      )
      const h = box(watch, 'Hour', '#efffff', [0.008, 0.003, 0.026], [-0.006, 0.018, -0.007])
      h.rotation.y = 0.7
      const m = box(watch, 'Minute', '#5fffe2', [0.006, 0.003, 0.031], [0.011, 0.018, -0.008])
      m.rotation.y = -1
    } else {
      form(
        b,
        'Sweatband',
        8,
        [
          [-0.157, 0.068, 0.067],
          [-0.143, 0.071, 0.072],
          [-0.099, 0.076, 0.077],
          [-0.091, 0.071, 0.071],
        ],
        '#139e8f',
      )
      form(
        b,
        'SweatbandStripe',
        8,
        [
          [-0.125, 0.075, 0.075],
          [-0.113, 0.078, 0.077],
        ],
        '#93f7c4',
        false,
        false,
      )
    }
    form(
      b,
      'Fist' + s,
      8,
      [
        [-0.31, 0.036, 0.046],
        [-0.292, 0.075, 0.08],
        [-0.226, 0.09, 0.092],
        [-0.18, 0.075, 0.073],
        [-0.154, 0.05, 0.056],
      ],
      skin,
      true,
      true,
      0.84,
    )
    const thumb = form(
      b,
      'Thumb' + s,
      6,
      [
        [-0.051, 0.021, 0.02],
        [-0.033, 0.037, 0.037],
        [0.018, 0.041, 0.039],
        [0.052, 0.019, 0.015],
      ],
      '#ffbd8d',
    )
    thumb.rotation.set(-0.22, 0, -0.44 * s)
    thumb.position.set(-s * 0.062, -0.219, 0.056)
    if (s < 0)
      for (let j = 0; j < 4; j++) {
        const u = j - 1.5
        const finger = joint(b, 'FingerBase' + j, u * 0.038, -0.268, 0.003)
        form(
          finger,
          'Finger' + j,
          5,
          [
            [-0.127 + (j === 0 ? 0.031 : j === 2 ? 0 : 0.016), 0.011, 0.014],
            [-0.084, 0.018, 0.022],
            [-0.013, 0.023, 0.026],
          ],
          skin,
        )
        digits.push(finger)
      }
    const l = joint(hips, 'Hip' + s, 0.125 * s, -0.015, 0),
      k = joint(l, 'Knee' + s, 0, -0.223, 0),
      f = joint(k, 'Ankle' + s, 0, -0.205, 0)
    form(
      l,
      'Pants' + s,
      8,
      [
        [-0.219, 0.105, 0.099],
        [-0.201, 0.112, 0.108],
        [-0.087, 0.119, 0.123],
        [0.017, 0.113, 0.122],
      ],
      trousers(s),
      true,
      true,
      0.87,
    )
    form(
      k,
      'Calf' + s,
      8,
      [
        [-0.211, 0.071, 0.074],
        [-0.106, 0.084, 0.084],
        [-0.05, 0.096, 0.099],
        [0.04, 0.088, 0.088],
      ],
      '#10182a',
    )
    form(
      k,
      'Sock' + s,
      8,
      [
        [-0.178, 0.08, 0.08],
        [-0.121, 0.083, 0.086],
        [-0.102, 0.089, 0.09],
      ],
      '#e6efe5',
      false,
      false,
    )
    form(
      k,
      'SockStripe' + s,
      8,
      [
        [-0.127, 0.086, 0.089],
        [-0.117, 0.087, 0.09],
      ],
      '#163546',
      false,
      false,
    )
    form(
      f,
      'Outsole' + s,
      10,
      [
        [-0.096, 0.119, 0.218, 0.116],
        [-0.076, 0.133, 0.225, 0.123],
      ],
      '#132334',
      true,
      false,
      0.84,
    )
    form(
      f,
      'Midsole' + s,
      10,
      [
        [-0.077, 0.132, 0.225, 0.123],
        [-0.032, 0.136, 0.228, 0.124],
        [-0.021, 0.13, 0.216, 0.118],
      ],
      '#fff8dc',
      false,
      true,
      0.84,
    )
    form(
      f,
      'Sneaker' + s,
      10,
      [
        [-0.033, 0.13, 0.218, 0.117],
        [0.01, 0.129, 0.211, 0.116],
        [0.044, 0.106, 0.142, 0.104],
        [0.071, 0.093, 0.089, 0.095],
      ],
      shoes,
      false,
      true,
      0.86,
    )
    for (let n = 0; n < 2; n++) {
      const lace = box(
        f,
        'Lace' + s + '_' + n,
        '#e4f5e7',
        [0.101 - n * 0.009, 0.013, 0.016],
        [0, 0.039 + n * 0.017, 0.16 - n * 0.039],
      )
      lace.rotation.x = 0.39
    }
    const strap = box(f, 'Heel' + s, '#ff8c3f', [0.048, 0.084, 0.021], [0, 0.039, -0.104])
    strap.rotation.x = 0.25
    legs.push([l, k, f, s])
    arms.push([a, b, s])
  }
  const strides = [
    // thigh pitch, knee flexion, toe pitch relative to the ground
    [-0.61, 1.57, 0.76],
    [-0.85, 1.37, 0.39],
    [-0.94, 0.9, -0.06],
    [-0.8, 0.44, -0.22],
    [-0.63, 0.23, -0.17],
    [-0.5, 0.27, -0.054],
    [-0.409, 0.36, 0],
    [-0.318, 0.44, 0],
    [-0.22, 0.45, 0.01],
    [-0.085, 0.411, 0.055],
    [0.107, 0.334, 0.23],
    [0.26, 0.38, 0.48],
    [0.325, 0.659, 0.89],
    [0.237, 1.05, 1.063],
    [0.03, 1.395, 1.085],
    [-0.26, 1.581, 0.934],
  ]
  function cycle(t, k) {
    const a = (((t % 1) + 1) % 1) * 16,
      index = Math.floor(a),
      x = a - index,
      r = (i) => strides[(index + i + 16) % 16][k]
    const y0 = r(-1),
      y1 = r(0),
      y2 = r(1),
      y3 = r(2)
    return y1 + 0.5 * x * (y2 - y0 + x * (2 * y0 - 5 * y1 + 4 * y2 - y3 + x * (3 * y1 - 3 * y2 + y3 - y0)))
  }
  function pose(t, amp = 1, mode = 'jog', blink = false) {
    const v = t * TAU,
      sw = Math.sin(v) * amp,
      cs = Math.cos(v) * amp
    const wave = mode === 'wave',
      run = mode === 'jog',
      still = mode === 'still'
    if (still) {
      amp = 0
    }
    const step = wave || still ? 0 : sw * amp,
      jog = run ? amp : 0
    hips.position.set(wave ? -0.014 * amp : 0, 0.5, 0)
    hips.rotation.set(0, step * -0.056, (wave ? -0.043 : step * 0.023) * amp)
    torso.rotation.set(
      0.048 * amp + jog * 0.082 + (wave ? 0.02 * cs : 0),
      step * (0.236 + 0.135 * jog) + (wave ? 0.12 * amp : 0),
      wave ? 0.025 * amp : -step * 0.057,
    )
    head.rotation.set(
      -0.048 - 0.029 * jog + 0.022 * amp * Math.sin(2 * v - 0.7),
      -0.108 * step + (wave ? -0.08 * amp : 0),
      wave ? (0.063 + 0.041 * cs) * amp : 0.037 * step,
    )
    head.children[0].material.map = blink ? shut : face
    for (const [l, k, f, s] of legs) {
      if (run) {
        const u = t + (s > 0 ? 0 : 0.5)
        const thigh = cycle(u, 0),
          knee = cycle(u, 1),
          toe = cycle(u, 2)
        l.rotation.set(thigh * amp, 0, s * 0.048)
        k.rotation.set(knee * amp, 0, 0)
        f.rotation.set((toe - thigh - knee) * amp, 0.092 * s, 0)
        continue
      }
      const lift = wave || still ? 0 : Math.max(0, cs * s) * amp
      l.rotation.set(
        -0.46 * step * s - 0.27 * lift - (wave ? 0.08 * s * amp : 0),
        0.03 * s,
        s * (0.061 + (wave ? 0.05 * amp : 0)),
      )
      k.rotation.set((wave ? 0 : 0.123 * amp) + 0.38 * lift, 0, 0)
      f.rotation.set(
        -l.rotation.x * 0.78 - 0.82 * k.rotation.x,
        0.14 * s,
        still ? -s * 0.061 : wave ? -s * 0.077 : 0,
      )
    }
    // Plant the shoe on stance. The flight phase peaks at maximum stride.
    let lowest = Infinity
    for (const [, , f] of legs) {
      const shoe = f.children[0]
      shoe.updateWorldMatrix(true, false)
      const e = shoe.matrixWorld.elements,
        p = shoe.geometry.attributes.position
      for (let k = 0; k < 10; k++)
        lowest = Math.min(lowest, e[1] * p.getX(k) + e[5] * p.getY(k) + e[9] * p.getZ(k) + e[13])
    }
    hips.position.y += jog * 0.008 * (1 - Math.cos(v * 2)) - lowest
    for (const [i, digit] of digits.entries()) {
      digit.rotation.set(wave ? 0.06 : 0.17, 0, wave ? 0.155 * (i - 1.5) : 0)
      digit.scale.setScalar(wave ? 1 : 0.001)
    }
    for (const [a, b, s] of arms) {
      if (wave && s === -1) {
        a.rotation.set(-0.42 * amp, 0.25 * amp, -1.2 * amp - 0.17)
        b.rotation.set(-0.25 * amp, 0.09, (-1.12 - 0.196 * Math.sin(2 * v)) * amp)
      } else {
        const drive = (sw * 0.988 + cs * 0.154) * s * (wave ? 0 : amp)
        a.rotation.set(
          0.052 + 0.39 * jog + (0.43 + 0.37 * jog) * drive,
          s * (run ? -0.155 : 0.04) * amp,
          s * (0.461 - 0.056 * amp + 0.043 * drive),
        )
        b.rotation.set(-0.035 - (wave ? 0.14 : 0.25) * amp - 1.12 * jog + 0.13 * drive, 0, -s * 0.055)
      }
    }
  }
  pose(0, 0, 'still')
  return {
    root,
    pose,
    anim,
    hips,
    parts,
    digits,
    count: parts.reduce((sum, obj) => sum + obj.geometry.index.count / 3, 0),
  }
}
