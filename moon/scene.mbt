// One shared memory, with a 480x352 optical target, or 2x2 spatial samples.

///|
extern "wasm" fn store_pixel(p : Int32, v : Int32) -> Unit =
  #| (func (param i32 i32) (i32.store (local.get 0) (local.get 1)))

///|
extern "wasm" fn intensity(p : Int32) -> Int32 =
  #| (func (param i32) (result i32) (i32.load8_u (local.get 0)))

///|
extern "wasm" fn zero(p : Int32, n : Int32) -> Unit =
  #| (func (param i32 i32) (memory.fill (local.get 0) (i32.const 0) (local.get 1)))

///|
#export_name("begin")
pub fn begin_frame(scratch : Int32, scale : Int32) -> Unit {
  zero(scratch, 480 * 352 * 5 * scale * scale)
}

///|
/// Positions are eye-relative after the row-major, rigid 3x4 transform.
/// Input is a disposable stream (XYZ and intensity in 16 bytes).
/// first holds triangle indices. The solid prefix must be watertight.
/// The rest of the triangles are rendered two-sided.
#export_name("draw")
pub fn draw(
  scratch : Int32,
  scale : Int32,
  verts : Int32,
  count : Int32,
  first : Int32,
  solid : Int32,
  indices : Int32,
  focal : Float,
  a : Float,
  b : Float,
  c : Float,
  x : Float,
  d : Float,
  e : Float,
  f : Float,
  y : Float,
  g : Float,
  h : Float,
  i : Float,
  z : Float,
) -> Unit {
  let width = 480 * scale
  let height = 352 * scale
  let cx : Float = fp(scale) * 240.0 - 0.5
  let cy : Float = fp(scale) * 176.0 - 0.5
  let lens = fp(scale) * focal
  let mut codes = 15
  let mut p = verts
  let last = verts + 16 * count
  while p < last {
    let u = f32(p)
    let v = f32(p + 4)
    let w = f32(p + 8)
    let distance = -(g * u + h * v + i * w + z)
    if distance < 0.14 {
      write_f32(p + 8, -1.0)
    } else {
      let depth : Float = 1.0 / distance
      let size = lens * depth
      let px = cx + (a * u + b * v + c * w + x) * size
      let py = cy - (d * u + e * v + f * w + y) * size
      write_f32(p, px)
      write_f32(p + 4, py)
      write_f32(p + 8, depth)
      if codes != 0 {
        let horiz = if px < 0.0 { 1 } else if px >= fp(width) { 2 } else { 0 }
        let vert = if py < 0.0 { 4 } else if py >= fp(height) { 8 } else { 0 }
        codes = codes & (horiz | vert)
      }
    }
    p += 16
  }
  if codes != 0 {
    return
  }
  raster(
    verts,
    first,
    first + solid * 2,
    first + indices * 2,
    scratch,
    scratch + width * height * 4,
    width,
    height,
  )
}

///|
#inline
fn pixel(l : Int32) -> Int32 {
  let green = if l > 255 { 255 } else { l }
  -16777216 |
  ((64 * green + 127) / 255) |
  (green << 8) |
  (((94 * green + 127) / 255) << 16)
}

///|
/// Return lit pixel count for an optional, non-intrusive recovery cue.
/// Never construct a second color image in the JS host.
#export_name("finish")
pub fn resolve(scratch : Int32, scale : Int32, out : Int32) -> Int32 {
  let base = scratch + 480 * 352 * 4 * scale * scale
  let mut count = 0
  let mut dst = out
  zero(out, 480 * 352 * 4)
  if scale == 1 {
    let mut at = base
    let end = at + 480 * 352
    while at < end {
      let n = intensity(at)
      if n > 0 {
        store_pixel(dst, pixel(n))
        count += 1
      }
      dst += 4
      at += 1
    }
  } else {
    let mut line = base
    let end = line + 960 * 704
    while line < end {
      let mut at = line
      let stop = line + 960
      while at < stop {
        let v = intensity(at) +
          intensity(at + 1) +
          intensity(at + 960) +
          intensity(at + 961)
        if v > 0 {
          store_pixel(dst, pixel((v + 2) >> 2))
          count += 1
        }
        at += 2
        dst += 4
      }
      line += 1920
    }
  }
  count
}
