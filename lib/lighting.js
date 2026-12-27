// Optional object-space Lambert lighting, before Mono3D.draw projects the
// disposable XYZ + green stream. Rebuild area normals on the *posed* mesh.
// The supplied intensities may already include shading. This is a gain,
// not a reconstruction of the original albedo or the author's normals.
export function createLighting(capacity){
  if(!Number.isSafeInteger(capacity)||capacity<1)throw RangeError('lighting capacity')
  const normals=new Float64Array(3*capacity)
  const gain=x=>Number.isFinite(x)&&x>=0&&Number.isFinite(Math.fround(x))

  function apply(v,indices,{ambient,lights}){
    if(!(v instanceof Float32Array)||!v.length||v.length%4||v.length>4*capacity||
       !(indices instanceof Uint16Array)||indices.length%3||
       (v.buffer===indices.buffer&&v.byteOffset<indices.byteOffset+indices.byteLength&&
         indices.byteOffset<v.byteOffset+v.byteLength)||
       !gain(ambient)||!Array.isArray(lights))throw RangeError('lighting inputs')
    const sources=[]
    for(const light of lights){
      const [x,y,z,power]=light
      const length=Math.hypot(x,y,z)
      if(light.length!==4||![x,y,z,length].every(Number.isFinite)||!length||!gain(power))
        throw RangeError('directional light')
      sources.push([x/length,y/length,z/length,power])
    }
    for(let i=0;i<v.length;i+=4){
      if(!Number.isFinite(v[i]+v[i+1]+v[i+2])||!(v[i+3]>=0&&v[i+3]<=255))
        throw RangeError('lighting vertex')
    }
    normals.fill(0,0,v.length/4*3)
    for(let i=0;i<indices.length;i+=3){
      const a=4*indices[i],b=4*indices[i+1],c=4*indices[i+2]
      if(a>=v.length||b>=v.length||c>=v.length)throw RangeError('lighting index')
      const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2]
      const u=v[c]-v[a],w=v[c+1]-v[a+1],t=v[c+2]-v[a+2]
      const nx=y*t-z*w,ny=z*u-x*t,nz=x*w-y*u
      const p=3*indices[i],q=3*indices[i+1],r=3*indices[i+2]
      normals[p]+=nx;normals[p+1]+=ny;normals[p+2]+=nz
      normals[q]+=nx;normals[q+1]+=ny;normals[q+2]+=nz
      normals[r]+=nx;normals[r+1]+=ny;normals[r+2]+=nz
    }
    for(let i=3,p=0;i<v.length;i+=4,p+=3){
      if(v[i]<1)continue // keep palette index zero transparent
      const x=normals[p],y=normals[p+1],z=normals[p+2]
      const length=Math.sqrt(x*x+y*y+z*z)
      let factor=ambient
      if(length)for(let j=0;j<sources.length;j++){
        const s=sources[j]
        factor+=s[3]*Math.max(0,(x*s[0]+y*s[1]+z*s[2])/length)
      }
      v[i]=Math.max(1,Math.min(255,v[i]*factor))
    }
  }
  return {apply,bytes:normals.byteLength}
}
