import * as T from 'three'
// Single continuous surface from shoulders to feet and the end of the tail.
// Vertices on the back UV split have matching positions, weights and normals.
export function lowerBody(root, body, legs, tail, coat) {
  const xyz = [],
    uv = [],
    triangles = [],
    joints = [],
    weights = []
  const point = (p, u = 1, v = 0, bone = 0, w = 0) => {
    const k = xyz.length / 3
    xyz.push(...p)
    uv.push(u, v)
    joints.push(w < 1 ? 0 : bone, w > 0 && w < 1 ? bone : 0, 0, 0)
    weights.push(w < 1 ? 1 - w : 1, w > 0 && w < 1 ? w : 0, 0, 0)
    return k
  }
  const latitudes = [
    [0.303, 0, 0, 0],
    [0.2, 0.287, 0.238, 0],
    [0.008, 0.36, 0.317, 0.03],
    [-0.169, 0.379, 0.344, 0.031],
    [-0.307, 0.301, 0.228, 0.01],
  ]
  const rings = latitudes.map(([y, w, h, z], r) =>
    Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10 - 0.5) * Math.PI * 2
      const x = i === 0 || i === 10 || i === 5 ? 0 : w * Math.sin(a)
      const side = x > 0 ? 2 : 1
      const wLeg = r === 4 ? Math.min(0.23, Math.abs(x)) : 0
      return point([x, y, z + h * Math.cos(a)], i / 10, (y + 0.37) / 0.673, side, wLeg)
    }),
  )
  for (let j = 1; j < rings.length; j++)
    for (let i = 0; i < 10; i++) {
      if (j === 4 && i === 8) continue // opening for the root of the tail
      const a = rings[j - 1],
        b = rings[j]
      if (j !== 1) triangles.push(a[i], b[i], a[i + 1])
      triangles.push(b[i], b[i + 1], a[i + 1])
    }
  const innerBack = point([0, -0.355, -0.089], 0.5, 0),
    innerFront = point([0, -0.355, 0.089], 0.5, 0)
  for (const side of [-1, 1]) {
    const leg = side > 0 ? 2 : 1
    const start = triangles.length
    const haunch = Array.from({ length: 6 }, (_, i) => rings[4][5 + side * i])
    haunch.push(innerBack, innerFront)
    const [ankle, sole] = [
      [-0.404, 0.125, 0.139, 0.009, 0.88],
      [-0.531, 0.148, 0.181, 0.042, 1],
    ].map(([y, w, h, z, weight]) =>
      Array.from({ length: 6 }, (_, i) => {
        const theta = ((i - 0.5) * Math.PI) / 3
        return point(
          [side * (0.162 + w * Math.sin(theta)), y, z + h * Math.cos(theta)],
          0.5 + side * [0.04, 0.14, 0.25, 0.36, 0.46, 0.25][i],
          0,
          leg,
          weight,
        )
      }),
    )
    const bottom = point([0.162 * side, -0.553, 0.043], 0.5 + side * 0.25, 0, leg, 1)
    let a = 0,
      b = 0
    for (const move of 'ABABABABAABABA') {
      const from = haunch[a % 8],
        to = ankle[b % 6]
      triangles.push(from, to, move === 'A' ? haunch[++a % 8] : ankle[++b % 6])
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      triangles.push(ankle[i], sole[i], ankle[j], sole[i], sole[j], ankle[j], sole[i], bottom, sole[j])
    }
    if (side < 0)
      for (let i = start; i < triangles.length; i += 3) {
        const old = triangles[i]
        triangles[i] = triangles[i + 1]
        triangles[i + 1] = old
      }
  }
  // Parallel transport the cross-section as it curls upward.
  const curve = [
    [0.306, -0.237, -0.142, 0.064, 0],
    [0.365, -0.3, -0.181, 0.055, 0.06],
    [0.456, -0.355, -0.238, 0.053, 0.25],
    [0.555, -0.335, -0.298, 0.053, 0.55],
    [0.62, -0.233, -0.377, 0.054, 0.84],
    [0.628, -0.105, -0.451, 0.054, 1],
    [0.637, 0.002, -0.516, 0.056, 1],
    [0.676, 0.065, -0.551, 0.056, 1],
    [0.712, 0.085, -0.57, 0.042, 1],
    [0.746, 0.08, -0.577, 0, 1],
  ]
  const center = curve.map(([x, y, z]) => new T.Vector3(x, y, z))
  let prev = [rings[3][8], rings[4][8], rings[4][9], rings[3][9]]
  let axis = new T.Vector3(0.5, 0, 0.866)
  const sectionIds = []
  for (let j = 0; j < center.length - 1; j++) {
    const f = center[j + 1]
      .clone()
      .sub(center[Math.max(0, j - 1)])
      .normalize()
    axis.addScaledVector(f, -f.dot(axis)).normalize()
    const up = axis.clone().cross(f).normalize()
    const next = []
    for (let i = 0; i < 4; i++) {
      const angle = ((0.5 - i) * Math.PI) / 2
      const p = center[j]
        .clone()
        .addScaledVector(axis, curve[j][3] * Math.cos(angle))
        .addScaledVector(up, curve[j][3] * Math.sin(angle))
      next.push(point(p.toArray(), 0.86, 0.15, 3, curve[j][4]))
    }
    for (let i = 0; i < 4; i++) {
      const b = (i + 1) % 4
      triangles.push(prev[i], prev[b], next[i], prev[b], next[b], next[i])
    }
    prev = next
    sectionIds.push(next)
  }
  const end = point(center.at(-1).toArray(), 0.86, 0.15, 3, 1)
  for (let i = 0; i < 4; i++) triangles.push(prev[i], prev[(i + 1) % 4], end)
  const g = new T.BufferGeometry()
  g.setIndex(triangles)
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  g.computeVertexNormals()
  const n = g.attributes.normal
  const set = (i, v) => n.setXYZ(i, ...v.normalize().toArray())
  for (const i of rings[0]) n.setXYZ(i, 0, 1, 0)
  for (const row of rings.slice(1)) {
    const normal = new T.Vector3()
      .fromBufferAttribute(n, row[0])
      .add(new T.Vector3().fromBufferAttribute(n, row[10]))
    normal.x = 0
    for (const i of [row[0], row[10]]) set(i, normal)
  }
  for (let j = 0; j < sectionIds.length; j++)
    for (const i of sectionIds[j]) {
      const radial = new T.Vector3().fromBufferAttribute(g.attributes.position, i).sub(center[j]).normalize()
      if (j < 2) radial.lerp(new T.Vector3(0.76, -0.46, -0.47), j === 0 ? 0.88 : 0.35)
      if (j === 8) radial.addScaledVector(center[9].clone().sub(center[8]).normalize(), 0.85)
      set(i, radial)
    }
  coat.minFilter = T.LinearFilter
  const mesh = new T.SkinnedMesh(g, new T.MeshStandardMaterial({ map: coat, roughness: 0.75 }))
  mesh.name = 'Coat'
  root.add(mesh)
  root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton([body, ...legs, tail]))
  mesh.frustumCulled = false
}
