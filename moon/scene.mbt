// One shared memory, with a 480x352 optical target, or 2x2 spatial samples.

///|
extern "wasm" fn store_pixel(p : Int32, v : Int32) -> Unit =
  #| (func (param i32 i32) (i32.store (local.get 0) (local.get 1)))

///|
extern "wasm" fn zero(p : Int32, n : Int32) -> Unit =
  #| (func (param i32 i32) (memory.fill (local.get 0) (i32.const 0) (local.get 1)))

///|
/// Projects XYZ in place to screen x, y and 1 / distance, as the former
/// MoonBit loop did, without a call per vertex. A vertex nearer than 0.14 m
/// gets depth -1 so its triangles are dropped. Returns the AND of outcodes
/// (1 left, 2 right, 4 above, 8 below); non-zero means fully off screen.
/// Params: p last cx cy lens fw fh a b c x d e f y g h i z.
extern "wasm" fn project(
  p : Int32,
  last : Int32,
  cx : Float,
  cy : Float,
  lens : Float,
  fw : Float,
  fh : Float,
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
) -> Int32 =
  #|(func (param $p i32) (param $last i32) (param $cx f32) (param $cy f32) (param $lens f32) (param $fw f32) (param $fh f32)
  #| (param $a f32) (param $b f32) (param $c f32) (param $x f32) (param $d f32) (param $e f32) (param $f f32) (param $y f32)
  #| (param $g f32) (param $h f32) (param $i f32) (param $z f32) (result i32)
  #| (local $codes i32) (local $u f32) (local $v f32) (local $w f32) (local $distance f32) (local $depth f32)
  #| (local $size f32) (local $px f32) (local $py f32) (local $horiz i32) (local $vert i32)
  #| (local.set $codes (i32.const 15))
  #| (block $done
  #|  (br_if $done (i32.ge_s (local.get $p) (local.get $last)))
  #|  (loop $next
  #|   (local.set $u (f32.load (local.get $p)))
  #|   (local.set $v (f32.load offset=4 (local.get $p)))
  #|   (local.set $w (f32.load offset=8 (local.get $p)))
  #|   (local.set $distance (f32.neg (f32.add (f32.add (f32.add (f32.mul (local.get $g) (local.get $u)) (f32.mul (local.get $h) (local.get $v))) (f32.mul (local.get $i) (local.get $w))) (local.get $z))))
  #|   (if (f32.lt (local.get $distance) (f32.const 0.14))
  #|    (then (f32.store offset=8 (local.get $p) (f32.const -1)))
  #|    (else
  #|     (local.set $depth (f32.div (f32.const 1) (local.get $distance)))
  #|     (local.set $size (f32.mul (local.get $lens) (local.get $depth)))
  #|     (local.set $px (f32.add (local.get $cx) (f32.mul (f32.add (f32.add (f32.add (f32.mul (local.get $a) (local.get $u)) (f32.mul (local.get $b) (local.get $v))) (f32.mul (local.get $c) (local.get $w))) (local.get $x)) (local.get $size))))
  #|     (local.set $py (f32.sub (local.get $cy) (f32.mul (f32.add (f32.add (f32.add (f32.mul (local.get $d) (local.get $u)) (f32.mul (local.get $e) (local.get $v))) (f32.mul (local.get $f) (local.get $w))) (local.get $y)) (local.get $size))))
  #|     (f32.store (local.get $p) (local.get $px))
  #|     (f32.store offset=4 (local.get $p) (local.get $py))
  #|     (f32.store offset=8 (local.get $p) (local.get $depth))
  #|     (if (local.get $codes)
  #|      (then
  #|       (local.set $horiz (select (i32.const 1) (select (i32.const 2) (i32.const 0) (f32.ge (local.get $px) (local.get $fw))) (f32.lt (local.get $px) (f32.const 0))))
  #|       (local.set $vert (select (i32.const 4) (select (i32.const 8) (i32.const 0) (f32.ge (local.get $py) (local.get $fh))) (f32.lt (local.get $py) (f32.const 0))))
  #|       (local.set $codes (i32.and (local.get $codes) (i32.or (local.get $horiz) (local.get $vert))))))))
  #|   (local.set $p (i32.add (local.get $p) (i32.const 16)))
  #|   (br_if $next (i32.lt_s (local.get $p) (local.get $last)))))
  #| (local.get $codes))

///|
#export_name("begin")
pub fn begin_frame(scratch : Int32, scale : Int32, out : Int32) -> Unit {
  if scale != 1 {
    zero(scratch, 480 * 352 * 5 * scale * scale)
    return
  }
  // 1x has no intensity plane. Its space holds the output offset, the lit
  // count, a flag that raster() sets once a transparent colour is written
  // in this frame, and a 256-entry colour table. Index 0 stays transparent.
  let head = scratch + 480 * 352 * 4
  zero(scratch, 480 * 352 * 4)
  zero(out, 480 * 352 * 4)
  store_pixel(head, out)
  store_pixel(head + 4, 0)
  store_pixel(head + 8, 0)
  store_pixel(head + 64, 0)
  let mut n = 1
  while n < 256 {
    store_pixel(head + 64 + 4 * n, pixel(n))
    n += 1
  }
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
  let codes = project(
    verts,
    verts + 16 * count,
    cx,
    cy,
    lens,
    fp(width),
    fp(height),
    a,
    b,
    c,
    x,
    d,
    e,
    f,
    y,
    g,
    h,
    i,
    z,
  )
  if codes != 0 {
    return
  }
  let head = scratch + width * height * 4
  let direct = scale == 1
  let lit = raster(
    verts,
    first,
    first + solid * 2,
    first + indices * 2,
    scratch,
    head,
    width,
    height,
    if direct { read_i32(head) } else { -1 },
    head + 64,
  )
  if direct {
    store_pixel(head + 4, read_i32(head + 4) + lit)
  }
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
  if scale == 1 {
    // draw() already wrote the colours into out and kept the count.
    return read_i32(base + 4)
  }
  let mut count = 0
  zero(out, 480 * 352 * 4)
  if scale == 2 {
    count = downsample(base, out)
  }
  count
}

///|
/// 2x resolve without a call per sample: average each 2x2 block of the
/// intensity plane at line, write pixel((v + 2) >> 2) for non-zero blocks
/// into dst and return how many were written. Same integer math as pixel().
extern "wasm" fn downsample(line : Int32, dst : Int32) -> Int32 =
  #|(func (param $line i32) (param $dst i32) (result i32)
  #| (local $count i32) (local $end i32) (local $at i32) (local $stop i32)
  #| (local $a i64) (local $b i64) (local $s i64) (local $four i32)
  #| (local $v i32) (local $g i32) (local $pixel i32) (local $pair i64)
  #| (local.set $end (i32.add (local.get $line) (i32.const 675840)))
  #| (loop $lines
  #|  (local.set $at (local.get $line))
  #|  (local.set $stop (i32.add (local.get $line) (i32.const 960)))
  #|  (loop $group
  #|   (block $next
  #|    (local.set $a (i64.load (local.get $at)))
  #|    (local.set $b (i64.load offset=960 (local.get $at)))
  #|    ;; Four output pixels, each with two samples on each row. At most
  #|    ;; 4*255=1020 per unsigned 16-bit lane, so additions cannot carry.
  #|    ;; Pinned moonc cannot parse inline i64.eqz or i64.rotl.
  #|    (br_if $next (i64.eq (i64.or (local.get $a) (local.get $b)) (i64.const 0)))
  #|    (local.set $s (i64.add
  #|     (i64.add (i64.and (local.get $a) (i64.const 0x00ff00ff00ff00ff))
  #|      (i64.and (local.get $b) (i64.const 0x00ff00ff00ff00ff)))
  #|     (i64.add (i64.and (i64.shr_u (local.get $a) (i64.const 8)) (i64.const 0x00ff00ff00ff00ff))
  #|      (i64.and (i64.shr_u (local.get $b) (i64.const 8)) (i64.const 0x00ff00ff00ff00ff)))))
  #|    (local.set $four (i32.const 0))
  #|    (loop $pixel_loop
  #|     (local.set $v (i32.and (i32.wrap_i64 (local.get $s)) (i32.const 65535)))
  #|     ;; Test v before rounding. A sum of one produces opaque black.
  #|     (if (local.get $v)
  #|      (then
  #|       (local.set $g (i32.shr_u (i32.add (local.get $v) (i32.const 2)) (i32.const 2)))
  #|       (local.set $pixel (i32.or (i32.or (i32.or (i32.const -16777216)
  #|        (i32.div_u (i32.add (i32.mul (local.get $g) (i32.const 64)) (i32.const 127)) (i32.const 255)))
  #|        (i32.shl (local.get $g) (i32.const 8)))
  #|        (i32.shl (i32.div_u (i32.add (i32.mul (local.get $g) (i32.const 94)) (i32.const 127)) (i32.const 255)) (i32.const 16))))
  #|       ;; After any right shift the high lane is zero. This fast case
  #|       ;; is therefore possible only on the initial four nonzero sums.
  #|       (if (i64.eq (local.get $s)
  #|         (i64.or (i64.shl (local.get $s) (i64.const 16)) (i64.shr_u (local.get $s) (i64.const 48))))
  #|        (then
  #|         (local.set $pair (i64.mul (i64.extend_i32_u (local.get $pixel)) (i64.const 0x100000001)))
  #|         (i64.store (local.get $dst) (local.get $pair))
  #|         (i64.store offset=8 (local.get $dst) (local.get $pair))
  #|         (local.set $count (i32.add (local.get $count) (i32.const 4)))
  #|         (br $next)))
  #|       (i32.store (i32.add (local.get $dst) (local.get $four)) (local.get $pixel))
  #|       (local.set $count (i32.add (local.get $count) (i32.const 1)))))
  #|     (local.set $four (i32.add (local.get $four) (i32.const 4)))
  #|     (br_if $pixel_loop (i64.ne (local.tee $s (i64.shr_u (local.get $s) (i64.const 16))) (i64.const 0)))))
  #|   (local.set $at (i32.add (local.get $at) (i32.const 8)))
  #|   (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
  #|   (br_if $group (i32.lt_s (local.get $at) (local.get $stop))))
  #|  (local.set $line (i32.add (local.get $line) (i32.const 1920)))
  #|  (br_if $lines (i32.lt_s (local.get $line) (local.get $end))))
  #| (local.get $count))
