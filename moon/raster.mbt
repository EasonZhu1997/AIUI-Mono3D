// The frame buffer, z-buffer, indices and projected vertices live in the
// shared non-growing memory. All offsets in this file are byte offsets.

///|
extern "wasm" fn read_i32(p : Int32) -> Int32 =
  #| (func (param i32) (result i32) (i32.load (local.get 0)))

///|
extern "wasm" fn fp(a : Int32) -> Float =
  #| (func (param i32) (result f32) (f32.convert_i32_s (local.get 0)))

///|
/// Rasterizes Uint16 triangles [first, end) of projected vertices (screen x,
/// y, 1 / distance, intensity; 16 bytes each). Triangles before closed_end
/// belong to a closed shell and are back-face culled. Fine mane and eye
/// detail after it is two-sided. out < 0 writes the 2x intensity plane at
/// green. Otherwise 1x writes the palette colour into out and the result is
/// the change of lit pixels. For 1x, pal - 56 holds a frame flag that is
/// set once a transparent (index 0) colour has been written.
///
/// Written as one Wasm function without calls, so that baseline and simple
/// Wasm tiers do not pay a call per triangle, row, pixel or memory access.
/// The f32 operations and their order match the former MoonBit paint()
/// (baseline.wasm):
/// - pixel bounds use ceil / floor of the clamped min / max (lo/hi = select);
/// - culling: closed && det >= 0, or |det| < 0.001, or any depth <= 0
///   (tested in a different order, which only changes which test rejects);
/// - rows at least 8 pixels wide test only the padded column range
///   [first, stop] from the former row_start / row_stop divisions; there
///   p = b0 + first bx, q = c0 + first cx, then bx, cx are added per pixel;
/// - a pixel passes p >= -0.00008, q >= -0.00008 and p + q <= 1.00008;
/// - depth = z + p dz1 + q dz2 is kept when it is nearer than the z-buffer;
/// - intensity = l + p lb + q lc, truncated toward zero, low 8 bits stored.
///
/// Exact work skipping inside [first, stop]. A float sequence p += bx is
/// monotone, because round-to-nearest is monotone.
/// - Until both edge tests pass only p and q are advanced; a failing sum
///   test is left to the main loop, whose exit below is exact anywhere.
/// - After it, p < -0.00008 (or q) means that value is not growing, so the
///   rest of the range fails and the row ends at once.
/// - p + q > 1.00008 ends the row only when bx + cx exceeds 4 * 2^-24 times
///   the largest |p| + |q| the rest of the row can reach. Then the exact sum
///   grows every step despite rounding, and its rounded value cannot fall
///   back to 1.00008.
/// Lit count without reading the old colour: while no transparent colour
/// has been written this frame, a pixel holds a non-zero colour exactly when
/// its depth is non-zero, so a non-zero write adds (old depth == 0). After
/// the first transparent write the exact read-old-colour path is used.
extern "wasm" fn raster(
  vertices : Int32,
  first : Int32,
  closed_end : Int32,
  end : Int32,
  zbuf : Int32,
  green : Int32,
  width : Int32,
  height : Int32,
  out : Int32,
  pal : Int32,
) -> Int32 =
  #|(func (param $vertices i32) (param $tri i32) (param $closed_end i32) (param $end i32) (param $zbuf i32)
  #| (param $green i32) (param $width i32) (param $height i32) (param $out i32) (param $pal i32) (result i32)
  #| (local $lit i32) (local $a i32) (local $b i32) (local $c i32) (local $fw f32) (local $fh f32)
  #| (local $xa f32) (local $xb f32) (local $xc f32) (local $ya f32) (local $yb f32) (local $yc f32)
  #| (local $za f32) (local $zb f32) (local $zc f32) (local $det f32) (local $m f32)
  #| (local $x0 i32) (local $x1 i32) (local $y0 i32) (local $y1 i32)
  #| (local $bx f32) (local $by f32) (local $cx f32) (local $cy f32) (local $b0 f32) (local $c0 f32)
  #| (local $z f32) (local $dz1 f32) (local $dz2 f32) (local $l f32) (local $lb f32) (local $lc f32)
  #| (local $zrow i32) (local $stop_row i32) (local $stride i32) (local $cols i32) (local $wide i32)
  #| (local $start i32) (local $stop i32) (local $t f32) (local $rest f32) (local $flast f32)
  #| (local $p f32) (local $q f32) (local $sx f32) (local $step f32)
  #| (local $depth f32) (local $old f32) (local $off i32) (local $last i32) (local $delta i32)
  #| (local $gbase i32) (local $dst i32) (local $before i32) (local $colour i32) (local $zeros i32)
  #| (local.set $fw (f32.convert_i32_s (i32.sub (local.get $width) (i32.const 1))))
  #| (local.set $fh (f32.convert_i32_s (i32.sub (local.get $height) (i32.const 1))))
  #| (local.set $delta (i32.sub (local.get $out) (local.get $zbuf)))
  #| (local.set $gbase (i32.sub (local.get $green) (i32.shr_u (local.get $zbuf) (i32.const 2))))
  #| (local.set $stride (i32.shl (local.get $width) (i32.const 2)))
  #| (if (i32.ge_s (local.get $out) (i32.const 0))
  #|  (then (local.set $zeros (i32.load (i32.sub (local.get $pal) (i32.const 56))))))
  #| (block $done
  #|  (br_if $done (i32.ge_s (local.get $tri) (local.get $end)))
  #|  (loop $triangles
  #|   (block $next
  #|    (local.set $a (i32.add (local.get $vertices) (i32.shl (i32.load16_u (local.get $tri)) (i32.const 4))))
  #|    (local.set $b (i32.add (local.get $vertices) (i32.shl (i32.load16_u offset=2 (local.get $tri)) (i32.const 4))))
  #|    (local.set $c (i32.add (local.get $vertices) (i32.shl (i32.load16_u offset=4 (local.get $tri)) (i32.const 4))))
  #|    (local.set $xa (f32.load (local.get $a)))
  #|    (local.set $xb (f32.load (local.get $b)))
  #|    (local.set $xc (f32.load (local.get $c)))
  #|    (local.set $ya (f32.load offset=4 (local.get $a)))
  #|    (local.set $yb (f32.load offset=4 (local.get $b)))
  #|    (local.set $yc (f32.load offset=4 (local.get $c)))
  #|    ;; Back faces of the closed shells are about half of all triangles:
  #|    ;; reject them before any bound is computed.
  #|    (local.set $det (f32.sub (f32.mul (f32.sub (local.get $xb) (local.get $xa)) (f32.sub (local.get $yc) (local.get $ya)))
  #|     (f32.mul (f32.sub (local.get $xc) (local.get $xa)) (f32.sub (local.get $yb) (local.get $ya)))))
  #|    (br_if $next (i32.and (i32.lt_s (local.get $tri) (local.get $closed_end)) (f32.ge (local.get $det) (f32.const 0))))
  #|    (br_if $next (f32.lt (f32.abs (local.get $det)) (f32.const 0.001)))
  #|    (local.set $m (select (local.get $xb) (local.get $xc) (f32.lt (local.get $xb) (local.get $xc))))
  #|    (local.set $m (select (local.get $xa) (local.get $m) (f32.lt (local.get $xa) (local.get $m))))
  #|    (local.set $x0 (i32.trunc_f32_s (f32.ceil (select (f32.const 0) (local.get $m) (f32.gt (f32.const 0) (local.get $m))))))
  #|    (local.set $m (select (local.get $xb) (local.get $xc) (f32.gt (local.get $xb) (local.get $xc))))
  #|    (local.set $m (select (local.get $xa) (local.get $m) (f32.gt (local.get $xa) (local.get $m))))
  #|    (local.set $x1 (i32.trunc_f32_s (f32.floor (select (local.get $fw) (local.get $m) (f32.lt (local.get $fw) (local.get $m))))))
  #|    (br_if $next (i32.gt_s (local.get $x0) (local.get $x1)))
  #|    (local.set $m (select (local.get $yb) (local.get $yc) (f32.lt (local.get $yb) (local.get $yc))))
  #|    (local.set $m (select (local.get $ya) (local.get $m) (f32.lt (local.get $ya) (local.get $m))))
  #|    (local.set $y0 (i32.trunc_f32_s (f32.ceil (select (f32.const 0) (local.get $m) (f32.gt (f32.const 0) (local.get $m))))))
  #|    (local.set $m (select (local.get $yb) (local.get $yc) (f32.gt (local.get $yb) (local.get $yc))))
  #|    (local.set $m (select (local.get $ya) (local.get $m) (f32.gt (local.get $ya) (local.get $m))))
  #|    (local.set $y1 (i32.trunc_f32_s (f32.floor (select (local.get $fh) (local.get $m) (f32.lt (local.get $fh) (local.get $m))))))
  #|    (br_if $next (i32.gt_s (local.get $y0) (local.get $y1)))
  #|    (local.set $za (f32.load offset=8 (local.get $a)))
  #|    (local.set $zb (f32.load offset=8 (local.get $b)))
  #|    (local.set $zc (f32.load offset=8 (local.get $c)))
  #|    (br_if $next (i32.or (i32.or (f32.le (local.get $za) (f32.const 0)) (f32.le (local.get $zb) (f32.const 0))) (f32.le (local.get $zc) (f32.const 0))))
  #|    (local.set $bx (f32.div (f32.sub (local.get $yc) (local.get $ya)) (local.get $det)))
  #|    (local.set $by (f32.div (f32.sub (local.get $xa) (local.get $xc)) (local.get $det)))
  #|    (local.set $cx (f32.div (f32.sub (local.get $ya) (local.get $yb)) (local.get $det)))
  #|    (local.set $cy (f32.div (f32.sub (local.get $xb) (local.get $xa)) (local.get $det)))
  #|    (local.set $b0 (f32.add (f32.mul (f32.sub (f32.convert_i32_s (local.get $x0)) (local.get $xa)) (local.get $bx))
  #|     (f32.mul (f32.sub (f32.convert_i32_s (local.get $y0)) (local.get $ya)) (local.get $by))))
  #|    (local.set $c0 (f32.add (f32.mul (f32.sub (f32.convert_i32_s (local.get $x0)) (local.get $xa)) (local.get $cx))
  #|     (f32.mul (f32.sub (f32.convert_i32_s (local.get $y0)) (local.get $ya)) (local.get $cy))))
  #|    (local.set $l (f32.load offset=12 (local.get $a)))
  #|    (local.set $lb (f32.sub (f32.load offset=12 (local.get $b)) (local.get $l)))
  #|    (local.set $lc (f32.sub (f32.load offset=12 (local.get $c)) (local.get $l)))
  #|    (local.set $z (local.get $za))
  #|    (local.set $dz1 (f32.sub (local.get $zb) (local.get $za)))
  #|    (local.set $dz2 (f32.sub (local.get $zc) (local.get $za)))
  #|    (local.set $sx (f32.add (local.get $bx) (local.get $cx)))
  #|    (local.set $step (f32.add (f32.abs (local.get $bx)) (f32.abs (local.get $cx))))
  #|    (local.set $cols (i32.sub (local.get $x1) (local.get $x0)))
  #|    (local.set $wide (i32.ge_s (local.get $cols) (i32.const 8)))
  #|    (local.set $flast (f32.convert_i32_s (local.get $cols)))
  #|    (local.set $zrow (i32.add (local.get $zbuf) (i32.shl (i32.add (i32.mul (local.get $y0) (local.get $width)) (local.get $x0)) (i32.const 2))))
  #|    (local.set $stop_row (i32.add (local.get $zbuf) (i32.shl (i32.add (i32.mul (local.get $y1) (local.get $width)) (local.get $x0)) (i32.const 2))))
  #|    (loop $rows
  #|     (block $skip
  #|      (local.set $start (i32.const 0))
  #|      (local.set $stop (local.get $cols))
  #|      (if (local.get $wide)
  #|       (then
  #|        ;; The former row_start / row_stop, operation for operation.
  #|        (local.set $t (f32.const 0))
  #|        (if (f32.gt (local.get $bx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (f32.sub (f32.const -0.00008) (local.get $b0)) (local.get $bx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.gt (local.get $t) (local.get $m)))))
  #|         (else
  #|          (br_if $skip (i32.and (f32.eq (local.get $bx) (f32.const 0)) (f32.lt (local.get $b0) (f32.const -0.00008))))))
  #|        (if (f32.gt (local.get $cx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (f32.sub (f32.const -0.00008) (local.get $c0)) (local.get $cx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.gt (local.get $t) (local.get $m)))))
  #|         (else
  #|          (br_if $skip (i32.and (f32.eq (local.get $cx) (f32.const 0)) (f32.lt (local.get $c0) (f32.const -0.00008))))))
  #|        (local.set $rest (f32.sub (f32.sub (f32.const 1.00008) (local.get $b0)) (local.get $c0)))
  #|        (if (f32.lt (local.get $sx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (local.get $rest) (local.get $sx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.gt (local.get $t) (local.get $m)))))
  #|         (else
  #|          (br_if $skip (i32.and (f32.eq (local.get $sx) (f32.const 0)) (f32.lt (local.get $rest) (f32.const 0))))))
  #|        (br_if $skip (f32.gt (local.get $t) (local.get $flast)))
  #|        (local.set $start (i32.sub (i32.trunc_f32_s (f32.floor (local.get $t))) (i32.const 1)))
  #|        (if (i32.lt_s (local.get $start) (i32.const 0)) (then (local.set $start (i32.const 0))))
  #|        (local.set $t (local.get $flast))
  #|        (if (f32.lt (local.get $bx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (f32.sub (f32.const -0.00008) (local.get $b0)) (local.get $bx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.lt (local.get $t) (local.get $m))))))
  #|        (if (f32.lt (local.get $cx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (f32.sub (f32.const -0.00008) (local.get $c0)) (local.get $cx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.lt (local.get $t) (local.get $m))))))
  #|        (if (f32.gt (local.get $sx) (f32.const 0))
  #|         (then
  #|          (local.set $m (f32.div (local.get $rest) (local.get $sx)))
  #|          (local.set $t (select (local.get $t) (local.get $m) (f32.lt (local.get $t) (local.get $m))))))
  #|        (br_if $skip (f32.lt (local.get $t) (f32.const 0)))
  #|        (local.set $stop (i32.add (i32.trunc_f32_s (f32.ceil (local.get $t))) (i32.const 1)))
  #|        (if (i32.gt_s (local.get $stop) (local.get $cols)) (then (local.set $stop (local.get $cols))))
  #|        (br_if $skip (i32.gt_s (local.get $start) (local.get $stop)))))
  #|      (local.set $off (i32.add (local.get $zrow) (i32.shl (local.get $start) (i32.const 2))))
  #|      (local.set $last (i32.add (local.get $zrow) (i32.shl (local.get $stop) (i32.const 2))))
  #|      (local.set $p (f32.add (local.get $b0) (f32.mul (f32.convert_i32_s (local.get $start)) (local.get $bx))))
  #|      (local.set $q (f32.add (local.get $c0) (f32.mul (f32.convert_i32_s (local.get $start)) (local.get $cx))))
  #|      ;; Prefix: advance p and q until both edge tests pass. A failing sum
  #|      ;; test is left to the main loop, which handles it exactly.
  #|      (block $entered
  #|       (loop $advance
  #|        (br_if $entered (i32.and (f32.ge (local.get $p) (f32.const -0.00008)) (f32.ge (local.get $q) (f32.const -0.00008))))
  #|        (br_if $skip (i32.ge_u (local.get $off) (local.get $last)))
  #|        (local.set $off (i32.add (local.get $off) (i32.const 4)))
  #|        (local.set $p (f32.add (local.get $p) (local.get $bx)))
  #|        (local.set $q (f32.add (local.get $q) (local.get $cx)))
  #|        (br $advance)))
  #|      (if (i32.lt_s (local.get $out) (i32.const 0))
  #|       (then
  #|        ;; For zero gradients, an accepted pixel's finite p and q
  #|        ;; cannot change a valid intensity. Convert once per span.
  #|        ;; Keep exceptional inputs on the original per-pixel path.
  #|        (if (i32.and
  #|          (i32.and (f32.eq (local.get $lb) (f32.const 0)) (f32.eq (local.get $lc) (f32.const 0)))
  #|          (i32.and (f32.ge (local.get $l) (f32.const 0)) (f32.le (local.get $l) (f32.const 255))))
  #|         (then
  #|          (local.set $colour (i32.trunc_f32_s (local.get $l)))
  #|          (loop $flat_px
  #|           (br_if $skip (i32.or (f32.lt (local.get $p) (f32.const -0.00008)) (f32.lt (local.get $q) (f32.const -0.00008))))
  #|           (if (f32.le (f32.add (local.get $p) (local.get $q)) (f32.const 1.00008))
  #|            (then
  #|             (if (f32.gt
  #|               (local.tee $depth (f32.add (f32.add (local.get $z) (f32.mul (local.get $p) (local.get $dz1))) (f32.mul (local.get $q) (local.get $dz2))))
  #|               (f32.load (local.get $off)))
  #|              (then
  #|               (f32.store (local.get $off) (local.get $depth))
  #|               (i32.store8 (i32.add (local.get $gbase) (i32.shr_u (local.get $off) (i32.const 2)))
  #|                (local.get $colour)))))
  #|            (else
  #|             (br_if $skip (f32.gt (local.get $sx) (f32.mul (f32.const 0.00000024)
  #|              (f32.add (f32.add (f32.abs (local.get $p)) (f32.abs (local.get $q)))
  #|               (f32.mul (f32.convert_i32_s (i32.sub (local.get $last) (local.get $off))) (local.get $step))))))))
  #|           (local.set $p (f32.add (local.get $p) (local.get $bx)))
  #|           (local.set $q (f32.add (local.get $q) (local.get $cx)))
  #|           (br_if $flat_px (i32.le_u (local.tee $off (i32.add (local.get $off) (i32.const 4))) (local.get $last))))
  #|          (br $skip)))
  #|        (loop $green_px
  #|         (br_if $skip (i32.or (f32.lt (local.get $p) (f32.const -0.00008)) (f32.lt (local.get $q) (f32.const -0.00008))))
  #|         (if (f32.le (f32.add (local.get $p) (local.get $q)) (f32.const 1.00008))
  #|          (then
  #|           (if (f32.gt
  #|             (local.tee $depth (f32.add (f32.add (local.get $z) (f32.mul (local.get $p) (local.get $dz1))) (f32.mul (local.get $q) (local.get $dz2))))
  #|             (f32.load (local.get $off)))
  #|            (then
  #|             (f32.store (local.get $off) (local.get $depth))
  #|             (i32.store8 (i32.add (local.get $gbase) (i32.shr_u (local.get $off) (i32.const 2)))
  #|              (i32.trunc_f32_s (f32.add (f32.add (local.get $l) (f32.mul (local.get $p) (local.get $lb))) (f32.mul (local.get $q) (local.get $lc))))))))
  #|          (else
  #|           (br_if $skip (f32.gt (local.get $sx) (f32.mul (f32.const 0.00000024)
  #|            (f32.add (f32.add (f32.abs (local.get $p)) (f32.abs (local.get $q)))
  #|             (f32.mul (f32.convert_i32_s (i32.sub (local.get $last) (local.get $off))) (local.get $step))))))))
  #|         (local.set $p (f32.add (local.get $p) (local.get $bx)))
  #|         (local.set $q (f32.add (local.get $q) (local.get $cx)))
  #|         (br_if $green_px (i32.le_u (local.tee $off (i32.add (local.get $off) (i32.const 4))) (local.get $last)))))
  #|       (else
  #|        (loop $rgba_px
  #|         (br_if $skip (i32.or (f32.lt (local.get $p) (f32.const -0.00008)) (f32.lt (local.get $q) (f32.const -0.00008))))
  #|         (if (f32.le (f32.add (local.get $p) (local.get $q)) (f32.const 1.00008))
  #|          (then
  #|           (if (f32.gt
  #|             (local.tee $depth (f32.add (f32.add (local.get $z) (f32.mul (local.get $p) (local.get $dz1))) (f32.mul (local.get $q) (local.get $dz2))))
  #|             (local.tee $old (f32.load (local.get $off))))
  #|            (then
  #|             (f32.store (local.get $off) (local.get $depth))
  #|             (if (local.get $zeros)
  #|              (then
  #|               ;; Exact path. A zero depth was never written, so its colour is still 0.
  #|               (local.set $dst (i32.add (local.get $off) (local.get $delta)))
  #|               (local.set $before (if (result i32) (f32.eq (local.get $old) (f32.const 0))
  #|                (then (i32.const 0)) (else (i32.ne (i32.load (local.get $dst)) (i32.const 0)))))
  #|               (i32.store (local.get $dst) (local.tee $colour (i32.load (i32.add (local.get $pal) (i32.shl (i32.and (i32.trunc_f32_s (f32.add (f32.add (local.get $l) (f32.mul (local.get $p) (local.get $lb))) (f32.mul (local.get $q) (local.get $lc)))) (i32.const 255)) (i32.const 2))))))
  #|               (local.set $lit (i32.add (local.get $lit) (i32.sub (i32.ne (local.get $colour) (i32.const 0)) (local.get $before)))))
  #|              (else
  #|               ;; No transparent colour yet, so the old colour is non-zero
  #|               ;; exactly when the old depth is.
  #|               (i32.store (i32.add (local.get $off) (local.get $delta)) (local.tee $colour (i32.load (i32.add (local.get $pal) (i32.shl (i32.and (i32.trunc_f32_s (f32.add (f32.add (local.get $l) (f32.mul (local.get $p) (local.get $lb))) (f32.mul (local.get $q) (local.get $lc)))) (i32.const 255)) (i32.const 2))))))
  #|               (if (local.get $colour)
  #|                (then (local.set $lit (i32.add (local.get $lit) (f32.eq (local.get $old) (f32.const 0)))))
  #|                (else
  #|                 (local.set $zeros (i32.const 1))
  #|                 (local.set $lit (i32.sub (local.get $lit) (f32.ne (local.get $old) (f32.const 0)))))))))))
  #|          (else
  #|           (br_if $skip (f32.gt (local.get $sx) (f32.mul (f32.const 0.00000024)
  #|            (f32.add (f32.add (f32.abs (local.get $p)) (f32.abs (local.get $q)))
  #|             (f32.mul (f32.convert_i32_s (i32.sub (local.get $last) (local.get $off))) (local.get $step))))))))
  #|         (local.set $p (f32.add (local.get $p) (local.get $bx)))
  #|         (local.set $q (f32.add (local.get $q) (local.get $cx)))
  #|         (br_if $rgba_px (i32.le_u (local.tee $off (i32.add (local.get $off) (i32.const 4))) (local.get $last)))))))
  #|     (local.set $zrow (i32.add (local.get $zrow) (local.get $stride)))
  #|     (local.set $b0 (f32.add (local.get $b0) (local.get $by)))
  #|     (local.set $c0 (f32.add (local.get $c0) (local.get $cy)))
  #|     (br_if $rows (i32.le_u (local.get $zrow) (local.get $stop_row)))))
  #|   (local.set $tri (i32.add (local.get $tri) (i32.const 6)))
  #|   (br_if $triangles (i32.lt_s (local.get $tri) (local.get $end)))))
  #| (if (i32.ge_s (local.get $out) (i32.const 0))
  #|  (then (i32.store (i32.sub (local.get $pal) (i32.const 56)) (local.get $zeros))))
  #| (local.get $lit))
