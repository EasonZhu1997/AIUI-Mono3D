// AIUI Mono3D · MIT. Keep the accompanying LICENSE when redistributing.
// Canvas space is 480 × 352. The caller owns clearing, composition, timing and flush.
export function createRunner(ctx, initialStyle = 'misa') {
  const ink = '#042a12', black = '#001006', shade = '#0b5529'
  const green = '#20b859', mint = '#68ff85', light = '#bbffd2'
  const { sin, cos } = Math
  // Hip centre, neck, head, then two groups of seven joints.
  // Each group holds hip/knee/ankle/toe and shoulder/elbow/wrist.
  const joints = Array.from({ length: 17 }, () => [0, 0, 0])
  let style
  function setStyle(name) {
    if (name !== 'misa' && name !== 'monkey' && name !== 'space' && name !== 'tianyi') {
      throw new RangeError('Expected misa, monkey, space or tianyi')
    }
    style = name
  }
  setStyle(initialStyle)

  function project(i, x, y, z, s, c) {
    const scale = 1000 / (6.2 + s * x - c * z)
    const p = joints[i]
    p[0] = 240 + scale * (x * c + z * s)
    p[1] = 171 - scale * y
    p[2] = scale
  }

  function pose(t, yaw) {
    const phase = t * 7.539822
    const swing = sin(phase), stride = cos(phase)
    const view = yaw + .51 * sin(.68 * t + .35)
    const s = sin(view), c = cos(view)
    const twist = view - .147 * swing
    const upperS = sin(twist), upperC = cos(twist)
    const hip = -.105 + .024 * swing * swing
    project(0, .023 * swing, hip + .032, 0, s, c)
    project(1, .009 * swing, hip + .29, .029, upperS, upperC)
    project(2, .007 * swing, hip + .565, .069, upperS, upperC)
    for (let side = -1; side <= 1; side += 2) {
      const base = side < 0 ? 3 : 10
      const f = side * swing, up = Math.max(0, f)
      const thigh = 1.2 * up - .07
      const shin = thigh - .13 - 1.13 * up - .73 * Math.max(0, -side * stride) * up
      const x = .101 * side + .023 * swing
      const kneeY = hip - .035 - .316 * cos(thigh), kneeZ = .316 * sin(thigh)
      const footY = kneeY - .301 * cos(shin), footZ = kneeZ + .301 * sin(shin)
      project(base, x, hip, 0, s, c)
      project(base + 1, x * 1.11, kneeY, kneeZ, s, c)
      project(base + 2, x * 1.2, footY, footZ, s, c)
      project(base + 3, x * 1.31, footY - .026, footZ + .119, s, c)
      const arm = -.84 * f + .03
      const elbowY = hip + .246 - .223 * cos(arm), elbowZ = .023 + .218 * sin(arm)
      project(base + 4, side * .158, hip + .239, .02, upperS, upperC)
      project(base + 5, side * .235, elbowY, elbowZ, upperS, upperC)
      project(base + 6, side * .21, elbowY - .207 * cos(arm + 1.12),
        elbowZ + .209 * sin(arm + 1.12), upperS, upperC)
    }
    return 14 * upperS
  }

  function pen(color, width) {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
  }
  function segment(x1, y1, x2, y2) {
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
  }
  function link(i, j) {
    segment(joints[i][0], joints[i][1], joints[j][0], joints[j][1])
  }
  function limb(i) {
    link(i, i + 1)
    ctx.lineTo(joints[i + 2][0], joints[i + 2][1])
  }
  function disk(color, x, y, r) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  function eyes(x, y, gap, color, t) {
    const h = t % 3.6 < .12 ? 1 : 5
    pen(color, 6)
    segment(x - gap, y - h, x - gap, y + h)
    segment(x + gap, y - h, x + gap, y + h)
    ctx.stroke()
  }
  function glasses(x, y, gap, radius, width) {
    pen(black, width)
    for (let d = -1; d <= 1; d += 2) {
      const cx = x + d * gap
      ctx.moveTo(cx + radius, y)
      ctx.arc(cx, y, radius, 0, Math.PI * 2)
    }
    ctx.stroke()
  }
  function face(x, y, offset, t) {
    const cx = x + offset
    if (style === 'space') {
      disk(mint, x, y, 39)
      pen(ink, 39)
      segment(cx - 17, y + 3, cx + 17, y + 3)
      ctx.stroke()
      eyes(cx, y + 2, 14, light, t)
      pen(mint, 4)
      segment(x, y - 32, x + 7, y - 50)
      ctx.stroke()
      disk(light, x + 7, y - 50, 5)
    } else if (style === 'monkey') {
      pen(green, 26)
      segment(x - 34, y, x + 34, y)
      ctx.stroke()
      disk(green, x, y - 5, 40)
      disk(light, cx, y + 3, 30)
      glasses(cx, y, 13, 11, 5)
      eyes(cx, y, 13, black, t)
    } else {
      disk(ink, x, y - 6, 42)
      disk(light, cx, y + 5, 33)
      pen(ink, 13)
      segment(cx - 28, y - 18, cx + 26, y - 18)
      ctx.stroke()
      if (style === 'misa') {
        glasses(cx, y + 2, 14, 12, 4)
        eyes(cx, y + 2, 13, black, t)
        pen(ink, 4)
        segment(cx - 9, y + 18, cx, y + 20)
        ctx.lineTo(cx + 9, y + 18)
        ctx.stroke()
        pen(black, 7)
        segment(cx - 8, y + 31, cx, y + 34)
        ctx.lineTo(cx + 8, y + 31)
        ctx.stroke()
      } else {
        pen(ink, 15)
        segment(cx - 17, y - 28, cx + 20, y - 11)
        ctx.stroke()
        pen(black, 4)
        segment(cx - 24, y + 3, cx - 7, y + 3)
        segment(cx + 7, y + 3, cx + 24, y + 3)
        segment(cx - 9, y + 24, cx - 6, y + 20)
        ctx.lineTo(cx + 6, y + 20)
        ctx.lineTo(cx + 9, y + 24)
        ctx.stroke()
        pen(shade, 3)
        segment(cx - 3, y + 11, cx + 2, y + 11)
        ctx.stroke()
      }
    }
  }

  function draw(seconds, yaw = 0) {
    const offset = pose(seconds, yaw)
    // The larger projected scale is nearer. This approximation suits front views.
    const nearLeg = joints[6][2] > joints[13][2] ? 3 : 10
    const nearArm = joints[9][2] > joints[16][2] ? 7 : 14
    ctx.save()
    ctx.lineCap = ctx.lineJoin = 'round'
    pen(shade, 22)
    limb(13 - nearLeg)
    limb(21 - nearArm)
    ctx.stroke()
    pen(green, 23)
    limb(nearLeg)
    ctx.stroke()
    pen(mint, 15)
    link(5, 6)
    link(12, 13)
    ctx.stroke()
    pen(green, 53)
    link(0, 1)
    ctx.stroke()
    const neck = joints[1]
    pen(mint, 5)
    segment(neck[0] - 14, neck[1] + 3, neck[0], neck[1] + 13)
    ctx.lineTo(neck[0] + 14, neck[1] + 3)
    ctx.stroke()
    face(joints[2][0], joints[2][1], offset, seconds)
    pen(shade, 23)
    limb(nearArm)
    ctx.stroke()
    pen(green, 17)
    limb(nearArm)
    ctx.stroke()
    disk(light, joints[9][0], joints[9][1], 9)
    disk(light, joints[16][0], joints[16][1], 9)
    ctx.restore()
  }

  return { draw, setStyle }
}
