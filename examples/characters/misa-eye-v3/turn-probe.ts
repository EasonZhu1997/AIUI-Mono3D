// Appended only to the dedicated local diagnostic module. The next turn
// clears this depth scratch before testing pixels. No extra memory pages.
export function probeMath(seed:i32):i32{
  let f:f32=.125
  for(let i=0;i<32768;i++){
    seed=seed*1664525+1013904223
    f=f*.9997+f32(seed&255)
  }
  return seed^reinterpret<i32>(f)
}

export function probeRandom(seed:i32):i32{
  let total=0
  for(let i=0;i<32768;i++){
    seed=seed*1664525+1013904223
    const p=280000+((seed>>>14)&262140)
    const value=load<i32>(p)^seed
    store<i32>(p,value)
    total+=value
  }
  return total
}

export function probeFill(seed:i32):i32{
  let total=0
  for(let i=0;i<32;i++){
    memory.fill(280000,u8(seed+i),262144)
    total+=load<u8>(280000+i)
  }
  return total
}
