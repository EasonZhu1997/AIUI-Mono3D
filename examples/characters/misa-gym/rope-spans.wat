(module
 (memory (export "memory") 62 62)
 ;; Four 480x352 planes, followed by compact spans (start word, count,
 ;; contiguous color words, contiguous depth words). Four-word alignment
 ;; permits conservative extra bytes, never a lost difference. The maximum
 ;; packed length is 352*(8+2*1920), ending before 62*65536.
 ;; Compare exact i64 bits, including signed zero, depth-only changes and NaNs.
 (func (export "scan") (result i32)
  (local $row i32) (local $a i32) (local $b i32) (local $pos i32) (local $length i32) (local $dst i32)
  (loop $rows
   (local.set $a (local.get $row))
   (local.set $row (i32.add (local.get $row) (i32.const 1920)))
   (local.set $b (local.get $row))
   (block $next
    (block $found
     (loop $left
      (br_if $found (i32.eqz (i64.eqz (i64.or
          (i64.or
           (i64.xor (i64.load (local.get $a)) (i64.load offset=1351680 (local.get $a)))
           (i64.xor (i64.load offset=8 (local.get $a)) (i64.load offset=1351688 (local.get $a))))
          (i64.or
           (i64.xor (i64.load offset=675840 (local.get $a)) (i64.load offset=2027520 (local.get $a)))
           (i64.xor (i64.load offset=675848 (local.get $a)) (i64.load offset=2027528 (local.get $a))))))))
      (local.set $a (i32.add (local.get $a) (i32.const 16)))
      (br_if $left (i32.lt_u (local.get $a) (local.get $b)))
      (br $next)))
    (loop $right
     (local.set $b (i32.sub (local.get $b) (i32.const 16)))
     (br_if $right (i64.eqz (i64.or
          (i64.or
           (i64.xor (i64.load (local.get $b)) (i64.load offset=1351680 (local.get $b)))
           (i64.xor (i64.load offset=8 (local.get $b)) (i64.load offset=1351688 (local.get $b))))
          (i64.or
           (i64.xor (i64.load offset=675840 (local.get $b)) (i64.load offset=2027520 (local.get $b)))
           (i64.xor (i64.load offset=675848 (local.get $b)) (i64.load offset=2027528 (local.get $b))))))))
    (local.set $length (i32.sub (i32.add (local.get $b) (i32.const 16)) (local.get $a)))
    (local.set $dst (i32.add (local.get $pos) (i32.const 2703360)))
    (i32.store (local.get $dst) (i32.shr_u (local.get $a) (i32.const 2)))
    (i32.store offset=4 (local.get $dst) (i32.shr_u (local.get $length) (i32.const 2)))
    (local.set $dst (i32.add (local.get $dst) (i32.const 8)))
    (memory.copy (local.get $dst) (i32.add (local.get $a) (i32.const 1351680)) (local.get $length))
    (memory.copy (i32.add (local.get $dst) (local.get $length))
      (i32.add (local.get $a) (i32.const 2027520)) (local.get $length))
    (local.set $pos (i32.add (i32.add (local.get $pos) (i32.const 8)) (i32.shl (local.get $length) (i32.const 1)))))
   (br_if $rows (i32.lt_u (local.get $row) (i32.const 675840))))
  (i32.shr_u (local.get $pos) (i32.const 2))))
