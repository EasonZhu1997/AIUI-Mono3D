// Misa 360. Measurements in millimetres in the local space of each rigid joint.
// A seam may duplicate attributes for shading; its endpoints always coincide.
const {cos,sin,PI,hypot}=Math
const unit=v=>v.map(x=>x/(hypot(...v)||1))
const tau=PI*2
export function geometry(){
  const groups=[]
  function batch(name,bone,tone){
    const points=[],indices=[]
    const at=(p,n)=>points.push([...p.map(x=>x/1000),...unit(n)])-1
    const tri=(a,b,c)=>indices.push(a,b,c)
    const quad=(a,b,c,d)=>{tri(a,b,c);tri(a,c,d)}
    const g={name,bone,tone,points,indices,at,tri,quad}
    groups.push(g)
    return g
  }
  // Closed skins. A ring starts at +Z and runs towards -X. The two caps
  // intentionally remain on the mesh when the articulation is bent.
  function shell(name,bone,n,bands,low,high,tints,adjust=null){
    const caches=new Map()
    const ring=bands.map(([y,w,d,dz=0,slope=0,dx=0],k)=>Array.from({length:n},(_,j)=>{
      const a=tau*j/n,xx=-sin(a),zz=cos(a)
      const pos=[dx+w*xx,y,dz+d*zz],normal=[xx,slope,zz*w/d]
      if(adjust)adjust(k,j,pos,normal)
      return [pos,normal]
    }))
    const count=bands.length
    const fetch=(k,j,tone)=>{
      if(!caches.has(tone))caches.set(tone,[batch(name,bone,tone),new Map()])
      const [g,map]=caches.get(tone)
      if(k<0||k>=count)j=0
      const key=k*n+j
      if(!map.has(key)){
        const v=k<0?[low,[0,-1,0]]:k===count?[high,[0,1,0]]:ring[k][j]
        map.set(key,g.at(...v))
      }
      return map.get(key)
    }
    for(let k=-1;k<count;k++)for(let j=0;j<n;j++){
      const b=(j+1)%n,tone=typeof tints==='function'?tints(k,j):tints[k+1]
      const A=fetch(k,j,tone),B=fetch(k,b,tone),C=fetch(k+1,j,tone),D=fetch(k+1,b,tone)
      const g=caches.get(tone)[0]
      if(k<0)g.tri(A,C,D)
      else if(k===count-1)g.tri(C,B,A)
      else {g.tri(A,C,B);g.tri(B,C,D)}
    }
  }
  // Head and hair share a closed surface all the way under the chin.
  shell('head',2,12,[
    [-345,204,223,65,-1.6],[-253,307,305,34,-.55],
    [-110,349,341,10,-.09],[84,364,348,-6,.18],
    [231,327,307,-21,.65],[346,218,200,-22,1.35]
  ],[0,-388,126],[2,397,-34],(k,j)=>{
    const side=Math.min(j,11-j)
    if(k>=3 || side>=3 || side===2 && k>=2){
      return k>=3&&[4,7,9].includes(j)?43:36
    }
    return 201
  },(k,j,p,n)=>{
    const s=Math.min(j,12-j)
    if(k===0&&s===0)p[2]=302
    if(k===1&&s===0)p[2]=343
    if(k===1&&s===4)p[1]-=32
    if(k===2&&s===3)p[1]-=43
    if(k===4&&s>2)p[1]+=(j%2===0?1:-1)*22
    if(s===1&&k===2)p[2]+=6
    if(s===2&&k===2)p[2]+=12
    if(k===3&&s===2)p[1]=34
    if(k>=1&&k<=4&&s>3){p[2]*=1.06;p[0]*=1.04}
    if(k===0&&s>3){p[2]*=1.16;p[1]-=12}
  })
  for(const s of [-1,1]){
    shell('ear',2,5,[[-201,73,60,4,-.64,340*s],[-110,71,63,4,.5,339*s]],
      [330*s,-248,4],[333*s,-65,3],[170,184,189])
  }
  // Swept locks. The roots enter the scalp under the crown.
  function lock(x,y,z,tx,ty,tz,w,bend,tone){
    const g=batch('fringe',2,tone),mid=(x+tx)/2+bend
    const a=g.at([x,y,z],[x*.002,.82,.65])
    const b=g.at([mid-w,(y+ty)/2-20,(z+tz)/2-7],[-.65,.16,.8])
    const c=g.at([mid+5,(y+ty)/2,(z+tz)/2+69],[mid*.002,.34,1])
    const d=g.at([mid+w,(y+ty)/2+12,(z+tz)/2-16],[.65,.04,.8])
    const e=g.at([tx,ty,tz],[tx*.002,-.52,.91])
    const f=g.at([mid,(y+ty)/2,(z+tz)/2-99],[0,0,-1])
    g.tri(a,b,c);g.tri(c,d,a);g.tri(b,e,c);g.tri(c,e,d)
    g.tri(a,f,b);g.tri(a,d,f);g.tri(e,b,f);g.tri(e,f,d)
  }
  lock(-95,326,167,-325,-35,186,73,-17,34)
  lock(16,366,151,-246,44,289,90,-30,42)
  lock(158,357,146,-91,64,356,99,-18,48)
  lock(220,295,178,27,78,361,79,25,38)
  lock(172,325,144,309,-32,210,80,26,40)
  // Surface accents sit on the skin and use outward-facing winding.
  function strip(name,bone,tone,pairs,reverse=false){
    const g=batch(name,bone,tone)
    for(let i=0;i<pairs.length;i++){
      const [a,b,n=[0,0,1]]=pairs[i]
      g.at(a,n);g.at(b,n)
      if(i){const j=i*2
        if(reverse)g.quad(j-2,j-1,j+1,j)
        else g.quad(j-2,j,j+1,j-1)
      }
    }
  }
  for(let i=0;i<2;i++){
    const s=i?1:-1
    function disc(tone,n,x,y,z,w,h,bulge){
      const g=batch('eye',i,tone)
      g.at([x,y,z+bulge],[0,0,1])
      for(let j=0;j<n;j++){const a=tau*j/n,u=cos(a),v=sin(a)
        g.at([x+w*u,y+h*v,z],[.5*u,.5*v,1])
      }
      for(let j=0;j<n;j++)g.tri(0,j+1,(j+1)%n+1)
    }
    disc(232,8,0,0,34,77,73,10)
    disc(10,8,-s*10,0,47,49,60,5)
    const glint=batch('eye',i,251)
    for(const [x,y] of [[-14,0],[0,-14],[14,0],[0,14]])glint.at([x-s*10-11,y+24,55],[0,0,1])
    glint.quad(0,1,2,3)
    strip('brow',2,18,[[67,32,36,342],[156,56,80,321],[233,29,34,276]]
      .map(([x,lo,hi,z])=>[[x*s,lo,z],[x*s,hi,z]]),s<0)
    // Closed, wedge-section rims. The third ring is behind the front bevel.
    const g=batch('glasses',2,12)
    const outline=[[48,-29],[92,-9],[277,-13],[322,-36],[301,-162],[252,-202],[114,-205],[65,-167]]
    for(const [x,y] of outline){
      const u=177+(x-177)*.765,v=-112+(y+112)*.724
      g.at([s*x,y,425-.146*x],[.18*s,.1,1])
      g.at([s*u,v,425-.146*u],[.04*s,.21,1])
      g.at([s*(x+u)/2,(y+v)/2,396-.073*(x+u)],[0,.2,-1])
    }
    for(let i=0;i<8;i++)for(let j=0;j<3;j++){
      const a=i*3,b=(a+3)%24,l=(j+1)%3
      if(s<0)g.quad(a+j,b+j,b+l,a+l)
      else g.quad(a+j,a+l,b+l,b+j)
    }
    prism([307*s,-48,370],[388*s,-72,-60],.84,1)
  }
  // Six vertices, two end caps and three pairs of side triangles.
  function prism(a,b,wide,tall){
    const g=batch('glasses',2,12),dir=unit(b.map((x,j)=>x-a[j]))
    const x=unit([dir[2],0,-dir[0]])
    for(const p of [a,b])for(const [u,v] of [[0,-23],[17,19],[-17,19]]){
      g.at(p.map((a,j)=>a+x[j]*u*wide+(j===1?v*tall:0)),[x[0]*u,v,x[2]*u])
    }
    g.tri(0,2,1);g.tri(3,4,5)
    for(let i=0;i<3;i++){const j=(i+1)%3;g.quad(i,j,j+3,i+3)}
  }
  prism([-67,-57,411],[67,-57,411],1,.84)
  const nose=batch('nose',2,187)
  nose.at([0,-164,395],[0,.05,1])
  for(let i=0;i<12;i++){
    const a=i*tau/12
    nose.at([42*cos(a),-164+36*sin(a),340],[cos(a),sin(a),.45])
  }
  for(let i=0;i<12;i++)nose.tri(0,1+i,1+(i+1)%12)
  strip('smile',2,15,[-98,-29,29,98].map(x=>{
    const y=-265+.00290*x*x,z=349-.00166*x*x
    return [[x,y-8,z],[x,y+9,z]]
  }))
  for(const j of [-1,0,1]){
    const g=batch('goatee',2,25),x=j*43,y=-348+Math.abs(j)*9
    for(const [u,v,d] of [[0,0,26],[0,32,0],[-29,7,-4],[0,-42,-19],[29,7,-4]])g.at([x+u,y+v,306+d-Math.abs(j)*9],[u,v,33])
    for(let k=0;k<4;k++)g.tri(0,k+1,(k+1)%4+1)
  }
  // Team jersey, taper, hem, neckline and a solid pelvis behind the shorts.
  shell('jersey',18,8,[[-46,251,157,0,-.1],[311,251,165,0,.08],[427,226,137,0,.54]],
    [0,-65,0],[0,505,0],[37,53,60,66],(k,j,p)=>{
      if(k===2&&(j===2||j===6))p[1]-=7
    })
  shell('neck',18,4,[[438,113,108,0,-.25],[594,100,102,0,.14]],[0,421,0],[0,640,0],[45,168,172])
  shell('shorts',25,5,[[-91,222,140,0,-.64],[49,214,134,0,.05]],[0,-139,0],[0,114,0],[56,56,56])
  // R badge lies on the slightly curved front of the jersey.
  const badge=batch('badge',18,238)
  function quad(x,y,u,v,a,b,c,d){
    const i=badge.points.length
    for(const [px,py] of [[x,y],[u,v],[a,b],[c,d]])badge.at([px,py,173-.22*Math.abs(px)-.10*Math.max(0,py-310)],[px*.001,0,1])
    badge.quad(i,i+1,i+2,i+3)
  }
  quad(-85,154,-30,154,-30,355,-85,355)
  quad(-30,310,42,310,49,355,-30,355)
  quad(42,310,88,302,72,334,49,355)
  quad(42,269,88,257,88,302,42,310)
  quad(39,220,88,257,42,269,27,262)
  quad(-30,220,39,220,27,262,-30,262)
  quad(-16,220,48,153,110,153,43,224)
  for(let j=0;j<2;j++){
    const B=9+j*7,F=19+j*3,s=j?1:-1
    shell('sleeve',B,5,[[-251,82,82,0,-.16],[-140,104,103,0,-.04],[-108,111,113,0,-.02],[34,107,113,0,.56]],
      [0,-330,0],[0,94,0],[181,197,29,167,165])
    shell('forearm',B-1,5,[[-226,57,60,0,-.4],[-173,62,69,0,-.06],[-37,78,78,0,.13]],
      [0,-266,0],[0,84,0],[192,j?16:184,206,199])
    shell('palm',B-2,5,[[-91,52,68,1,-.49],[-19,54,62,5,.27]],
      [0,-139,1],[0,47,0],[185,199,193])
    for(let n=0;n<4;n++){
      const len=[83,91,85,71][n]
      const g=batch('finger',B-6+n,204)
      for(const y of [6,-len])for(let k=0;k<3;k++){
        const a=tau*k/3,tip=y<0
        g.at([s*(tip?18:23)*cos(a),y,(tip?15:20)*sin(a)],[s*cos(a),tip?-.65:.05,sin(a)])
      }
      for(const f of [[0,2,1],[3,4,5],[0,1,3],[1,4,3],[1,2,4],[2,5,4],[2,0,5],[0,3,5]])
        g.tri(...(s<0?f.reverse():f))
    }
    shell('thumb',j?26:17,3,[[-44,26,24,0,-.35],[-8,28,26,0,.2]],
      [0,-71,0],[0,19,0],[194,202,206])
    shell('thigh',F+2,6,[[-388,91,92,0,-.29],[-216,121,124,2,-.03],[-23,126,130,0,.18]],
      [0,-463,0],[0,76,0],[69,71,55,55])
    shell('calf',F+1,5,[[-363,60,66,2,-.21],[-268,74,75,0,-.1],[-29,86,87,1,.1]],
      [0,-405,0],[0,79,0],[64,58,67,69])
    shell('shoe',F,7,[[-111,114,191,63,-.72],[-67,116,193,63,.01],[-11,98,165,53,.50]],
      [0,-112,63],[0,68,6],[107,222,43,74],(k,i,p,n)=>{
        if(k===2&&p[2]>100){p[1]-=17;n[1]+=.29}
        if(i===3||i===4)p[2]-=5
      })
  }
  return groups
}
