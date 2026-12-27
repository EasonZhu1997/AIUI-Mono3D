// Optional Lambert lighting, before Mono3D.draw projects the
// disposable XYZ + green stream. Rebuild area normals on the *posed* mesh.
// The supplied intensities may already include shading. This is a gain,
// not a reconstruction of the original albedo or the author's normals.
// Cross products transform by the cofactor matrix. This also handles
// nonuniform scale, reflected winding and zero-area posed triangles.
function eyeNormals(normals,count,matrix){
  if(matrix?.length!==12||!Array.from(matrix).every(x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))))
    throw RangeError('lighting matrix')
  const [a,b,c,,d,e,f,,g,h,i]=Array.from(matrix,Math.fround)
  const A=e*i-f*h,B=f*g-d*i,C=d*h-e*g
  const D=c*h-b*i,E=a*i-c*g,F=b*g-a*h
  const G=b*f-c*e,H=c*d-a*f,I=a*e-b*d
  for(let k=0;k<count;k+=3){
    const x=normals[k],y=normals[k+1],z=normals[k+2]
    normals[k]=A*x+B*y+C*z
    normals[k+1]=D*x+E*y+F*z
    normals[k+2]=G*x+H*y+I*z
  }
}

// Read each Uint16 index once for both strides. Even the maximum index
// fits the signed shift. Preserve face order through the Float64 sums.
function areaNormals(v,indices,normals){
  normals.fill(0,0,v.length/4*3)
  for(let i=0;i<indices.length;i+=3){
    const ia=indices[i],ib=indices[i+1],ic=indices[i+2]
    const a=ia<<2,b=ib<<2,c=ic<<2
    if(a>=v.length||b>=v.length||c>=v.length)throw RangeError('lighting index')
    const ax=v[a],ay=v[a+1],az=v[a+2]
    const x=v[b]-ax,y=v[b+1]-ay,z=v[b+2]-az
    const u=v[c]-ax,w=v[c+1]-ay,t=v[c+2]-az
    const nx=y*t-z*w,ny=z*u-x*t,nz=x*w-y*u
    const p=3*ia,q=3*ib,r=3*ic
    normals[p]+=nx;normals[p+1]+=ny;normals[p+2]+=nz
    normals[q]+=nx;normals[q+1]+=ny;normals[q+2]+=nz
    normals[r]+=nx;normals[r+1]+=ny;normals[r+2]+=nz
  }
}

// Select the pair once per draw. Keep the same two divisions and ordered
// additions as the general loop, including at Float32 rounding boundaries.
function shadePair(v,normals,ambient,sources){
  const [ax,ay,az,ap]=sources[0],[bx,by,bz,bp]=sources[1]
  for(let i=3,p=0;i<v.length;i+=4,p+=3){
    if(v[i]<1)continue // keep palette index zero transparent
    const x=normals[p],y=normals[p+1],z=normals[p+2]
    const length=Math.sqrt(x*x+y*y+z*z)
    let factor=ambient
    if(length){
      factor+=ap*Math.max(0,(x*ax+y*ay+z*az)/length)
      factor+=bp*Math.max(0,(x*bx+y*by+z*bz)/length)
    }
    v[i]=Math.max(1,Math.min(255,v[i]*factor))
  }
}

export function createLighting(capacity){
  if(!Number.isSafeInteger(capacity)||capacity<1)throw RangeError('lighting capacity')
  const normals=new Float64Array(3*capacity)
  const gain=x=>Number.isFinite(x)&&x>=0&&Number.isFinite(Math.fround(x))

  function apply(v,indices,{ambient,lights,space='model'},matrix){
    if(!(v instanceof Float32Array)||!v.length||v.length%4||v.length>4*capacity||
       !(indices instanceof Uint16Array)||indices.length%3||
       (v.buffer===indices.buffer&&v.byteOffset<indices.byteOffset+indices.byteLength&&
         indices.byteOffset<v.byteOffset+v.byteLength)||
       !gain(ambient)||!Array.isArray(lights)||!['eye','model'].includes(space))throw RangeError('lighting inputs')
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
    areaNormals(v,indices,normals)
    if(space==='eye')eyeNormals(normals,v.length/4*3,matrix)
    if(sources.length===2)return shadePair(v,normals,ambient,sources)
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
