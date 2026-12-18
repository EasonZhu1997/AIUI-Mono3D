// The frame buffer, z-buffer, indices and projected vertices live in the
// shared non-growing memory. All offsets in this file are byte offsets.

///|
extern "wasm" fn f32(p : Int32) -> Float =
  #| (func (param i32) (result f32) (f32.load (local.get 0)))

///|
extern "wasm" fn index_at(p : Int32) -> Int32 =
  #| (func (param i32) (result i32) (i32.load16_u (local.get 0)))

///|
extern "wasm" fn write_f32(p : Int32, v : Float) -> Unit =
  #| (func (param i32 f32) (f32.store (local.get 0) (local.get 1)))

///|
extern "wasm" fn write_u8(p : Int32, v : Int32) -> Unit =
  #| (func (param i32 i32) (i32.store8 (local.get 0) (local.get 1)))

///|
#inline
fn lo(a : Float, b : Float) -> Float {
  if a < b {
    a
  } else {
    b
  }
}

///|
#inline
fn hi(a : Float, b : Float) -> Float {
  if a > b {
    a
  } else {
    b
  }
}

///|
extern "wasm" fn fp(a : Int32) -> Float =
  #| (func (param i32) (result f32) (f32.convert_i32_s (local.get 0)))

///|
extern "wasm" fn floor_i(a : Float) -> Int32 =
  #| (func (param f32) (result i32) (i32.trunc_f32_s (f32.floor (local.get 0))))

///|
extern "wasm" fn ceil_i(a : Float) -> Int32 =
  #| (func (param f32) (result i32) (i32.trunc_f32_s (f32.ceil (local.get 0))))

///|
/// Only the closed body is culled. Fine mane and eye detail is two-sided.
fn paint(
  a : Int32,
  b : Int32,
  c : Int32,
  closed : Bool,
  zbuf : Int32,
  green : Int32,
  width : Int32,
  height : Int32,
) -> Unit {
  let x = f32(a)
  let r = f32(b)
  let u = f32(c)
  let x0 = ceil_i(hi(0.0, lo(x, lo(r, u))))
  let x1 = floor_i(lo(fp(width - 1), hi(x, hi(r, u))))
  if x0 > x1 {
    return
  }
  let y = f32(a + 4)
  let s = f32(b + 4)
  let v = f32(c + 4)
  let det = (r - x) * (v - y) - (u - x) * (s - y)
  if (closed && det >= 0.0) || (det > -0.001 && det < 0.001) {
    return
  }
  let y0 = ceil_i(hi(0.0, lo(y, lo(s, v))))
  let y1 = floor_i(lo(fp(height - 1), hi(y, hi(s, v))))
  if y0 > y1 {
    return
  }
  let z = f32(a + 8)
  let t = f32(b + 8)
  let w = f32(c + 8)
  if z <= 0.0 || t <= 0.0 || w <= 0.0 {
    return
  }
  let bx = (v - y) / det
  let by = (x - u) / det
  let cx = (y - s) / det
  let cy = (r - x) / det
  let mut b0 = (fp(x0) - x) * bx + (fp(y0) - y) * by
  let mut c0 = (fp(x0) - x) * cx + (fp(y0) - y) * cy
  let l = f32(a + 12)
  let lb = f32(b + 12) - l
  let lc = f32(c + 12) - l
  let dz1 = t - z
  let dz2 = w - z
  let mut row = y0 * width
  let end = y1 * width
  while row <= end {
    let mut k = row + x0
    let right = row + x1
    let mut p = b0
    let mut q = c0
    while k <= right {
      if p >= -0.00008 && q >= -0.00008 && p + q <= 1.00008 {
        let depth = z + p * dz1 + q * dz2
        let off = zbuf + 4 * k
        if depth > f32(off) {
          write_f32(off, depth)
          write_u8(green + k, (l + p * lb + q * lc).to_int())
        }
      }
      k += 1
      p += bx
      q += cx
    }
    row += width
    b0 += by
    c0 += cy
  }
}

///|
fn raster(
  vertices : Int32,
  first : Int32,
  closed_end : Int32,
  end : Int32,
  zbuf : Int32,
  green : Int32,
  width : Int32,
  height : Int32,
) -> Unit {
  let mut k = first
  while k < end {
    let a = vertices + 16 * index_at(k)
    let b = vertices + 16 * index_at(k + 2)
    let c = vertices + 16 * index_at(k + 4)
    paint(a, b, c, k < closed_end, zbuf, green, width, height)
    k += 6
  }
}
