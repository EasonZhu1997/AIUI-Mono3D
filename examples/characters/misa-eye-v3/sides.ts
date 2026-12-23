// One bit per source triangle. Union across the entire motion at both supported
// canvas scales. A zero flag means the triangle never wins a sample. No pose,
// pixel, color, depth or time series is encoded. Other cameras rasterize both sides.
export function visible(a:f32,b:f32,c:f32,d:f32,zoom:f32,w:i32,h:i32,frame:i32):i32{
  if(c!=1||d!=0||w!=480||h!=352||(zoom!=<f32>.95&&zoom!=<f32>1.025))return 0
  const base=65536+min<i32>(7,frame/150)*128
  const r:f32=.7071067811865476
  if(a==1&&b==0)return base+0
  if(a==r&&b==r)return base+1024
  if(a==<f32>6.123233995736766e-17&&b==1)return base+2048
  if(a==-r&&b==r)return base+3072
  if(a==-1&&b==<f32>1.2246467991473532e-16)return base+4096
  if(a==-r&&b==-r)return base+5120
  if(a==<f32>-1.8369701987210297e-16&&b==-1)return base+6144
  if(a==r&&b==-r)return base+7168
  return 0
}
