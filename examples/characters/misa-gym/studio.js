// World coordinates in metres. Window mullions, far hills, side rails and
// the split training circle occupy different depths. No screen-space backdrop.
export function studioLines(){
  const lines=[]
  const line=(a,b,tone)=>lines.push(...a,...b,tone)
  const polar=(r,t,y)=>[r*Math.cos(t),y,r*Math.sin(t)]
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,b=(i+1)*Math.PI/4
    const post=(phase,y)=>polar(3.65,phase,y)
    for(const [y,g] of [[.01,53],[.09,32],[.55,25],[2.5,54],[2.58,28],[2.84,41]])
      line(post(a,y),post(b,y),g)
    for(const [offset,g] of [[0,53],[.02,31],[.37,20]])
      line(post(a+offset,0),post(a+offset,2.84),g)
    line(post(a,2.84),polar(1.6,a,2.84),36)
    line(polar(1.6,a,2.84),polar(1.6,b,2.84),75)
  }
  for(let i=0;i<36;i++){
    const hill=k=>polar(4.8,k*Math.PI/18,1.1+.18*Math.sin(k*3.49)+.26*Math.cos(k*1.4))
    line(hill(i),hill((i+1)%36),26)
  }
  for(let i=-3;i<=3;i++){
    const u=.85*i,v=Math.sqrt(3.4**2-u*u)
    line([u,0,-v],[u,0,v],23)
    line([-v,0,u],[v,0,u],23)
  }
  for(let i=0;i<64;i++){
    const a=i*Math.PI/32,b=(i+1)*Math.PI/32
    line(polar(1.18,a,.01),polar(1.18,b,.01),64)
    if(i%16<11)line(polar(1.24,a,.01),polar(1.24,b,.01),94)
    if(i%2===0)line(polar(1.27,a,.01),polar(i%8?1.32:1.4,a,.01),i%8?58:122)
  }
  return new Float32Array(lines)
}
