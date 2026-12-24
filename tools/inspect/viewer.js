// Two-sided orthographic reference raster. Use a real depth buffer: sorting
// triangles by their centres can hide exactly the defect being investigated.
function raster(canvas,parts,view,centre,scale,highlight,segment,missing){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  const image=ctx.createImageData(w,h),pixels=image.data,z=new Float64Array(w*h).fill(-Infinity)
  const camera=p=>orbit(sub(p,centre),view)
  const screen=([x,y,d])=>[w/2+x*scale,h/2-y*scale,d]
  if(!parts){
    ctx.clearRect(0,0,w,h)
    ctx.textAlign='center';ctx.fillStyle='#ff937c';ctx.font='18px sans-serif'
    ctx.fillText(missing,w/2,h/2,w-12)
    return
  }
  for(const part of parts){
    const points=part.points.map(camera),p=points.map(screen),ids=part.indices
    const selected=highlight?.indexOf(part.name)??-1
    for(let k=0;k<ids.length;k+=3){
      const i=ids[k],j=ids[k+1],l=ids[k+2],a=p[i],b=p[j],c=p[l],area=orient(a,b,c)
      if(Math.abs(area)<1e-8)continue
      const left=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))),right=Math.min(w-1,Math.max(a[0],b[0],c[0]))
      const top=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))),bottom=Math.min(h-1,Math.max(a[1],b[1],c[1]))
      if(left>right||top>bottom)continue
      const n=cross(sub(points[j],points[i]),sub(points[l],points[i]))
      const light=.56+.44*Math.abs(dot(n,[-.35,.53,.77]))/norm(n)
      const tone=(part.tone??170)*.88+22
      const rgb=selected===0?[255,149,90]:selected>0?[109,243,221]:[tone*.74,tone*1.07,tone*.91]
      const dx=(b[1]-c[1])/area,dy=(c[1]-a[1])/area
      for(let y=top;y<=bottom;y++){
        let u=orient(b,c,[left,y])/area,v=orient(c,a,[left,y])/area
        for(let x=left;x<=right;x++,u+=dx,v+=dy){
          if(u<0||v<0||u+v>1)continue
          const at=y*w+x,d=u*a[2]+v*b[2]+(1-u-v)*c[2]
          if(d<=z[at])continue
          z[at]=d
          pixels[4*at]=light*rgb[0];pixels[4*at+1]=light*rgb[1]
          pixels[4*at+2]=light*rgb[2];pixels[4*at+3]=255
        }
      }
    }
  }
  ctx.putImageData(image,0,0)
  if(segment){
    const [a,b]=segment.map(p=>screen(camera(p)))
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineCap='round'
    ctx.lineWidth=8;ctx.strokeStyle='#100f12';ctx.stroke()
    ctx.lineWidth=4;ctx.strokeStyle='#ffe469';ctx.stroke()
  }
}

function openInspection(){
  const $=id=>document.getElementById(id)
  const {session,reports,labels}=JSON.parse($('data').textContent)
  const {models,clips,focus={}}=session,params=new URLSearchParams(location.search)
  for(const [key,value] of new URLSearchParams(location.hash.slice(1)))params.set(key,value)
  const locale=(params.get('lang')||document.documentElement.dataset.locale||navigator.language).slice(0,2)
  $('lang').value=Object.hasOwn(labels,locale)?locale:'en'
  const text=k=>labels[$('lang').value][k]
  const option=(id,key,label)=>$(id).add(new Option(label,key))
  for(const c of clips)option('action',c.action,c.action)
  const {views,pairs}=reports[0].options
  for(const yaw of views)for(const key of ['view','second'])option(key,yaw,yaw+'°')
  $('second').hidden=views.length===1
  const choose=(value,choices,fallback)=>choices.includes(value)?value:fallback
  const actions=clips.map(c=>c.action)
  $('action').value=choose(params.get('action')||focus.action,actions,actions[0])
  $('view').value=choose(Number(params.get('view')??focus.view),views,views[0])
  $('second').value=choose(Number(params.get('second')??NaN),views,views.find(y=>y!==+$('view').value)??views[0])
  $('zoom').checked=params.has('zoom')?params.get('zoom')==='1':focus.zoom===true
  const panels=models.map(()=>{
    const panel=document.createElement('article')
    panel.innerHTML='<div class="title"><b></b><span></span></div>'+
      '<figure><canvas></canvas><figcaption></figcaption></figure>'.repeat(Math.min(views.length,2))
    $('compare').appendChild(panel)
    return panel
  })
  $('compare').style.setProperty('--cols',models.length)
  let clip,rows,count,frame=0,items,byFrame,active,centre,span,anchor,playing=false,raf
  const severity={error:0,warning:1,info:2}
  const matches=e=>($('pair').value===''||e.rule===+$('pair').value)&&
    ($('filter').value==='all'||($('filter').value==='issues'?e.level!=='info':e.kind===$('filter').value))
  function language(){
    document.documentElement.lang=$('lang').value
    document.title='Mono3D · '+text('title')
    for(const el of document.querySelectorAll('[data-text]'))el.textContent=text(el.dataset.text)
    for(const k of ['earlier','later','prev','next'])$(k).title=text(k)
    for(const id of ['frame','slider'])$(id).setAttribute('aria-label',text('current'))
    $('second').setAttribute('aria-label',text('views')+' 2')
    $('pair').setAttribute('aria-label',text('rule'))
    const pair=$('pair').value
    $('pair').replaceChildren()
    option('pair','',text('allPairs'))
    pairs.forEach(({a,b},i)=>option('pair',i,a+' / '+b))
    $('pair').value=pair
    $('pair').hidden=!pairs.length
    $('filter').setAttribute('aria-label',text('all'))
    $('play').textContent=text(playing?'pause':'play')
    const selection=$('filter').value
    $('filter').replaceChildren()
    for(const k of ['issues','all',...Object.keys(levels)])option('filter',k,text(k))
    $('filter').value=selection||'issues'
    panels.forEach((panel,i)=>{
      const n=new Set(rows[i].events.filter(e=>e.level!=='info').map(e=>e.frame)).size
      panel.querySelector('b').textContent=text(i?'candidate':'original')+' · '+models[i].name
      const stats=panel.querySelector('span')
      stats.textContent=text('flagged')+' '+n+' / '+count
      stats.className=n?'warning':'muted'
    })
    index()
  }
  function load(f,initial=false){
    const i=actions.indexOf($('action').value)
    clip=clips[i];count=clip.tracks[0].length
    rows=reports.slice(i*models.length,(i+1)*models.length)
    items=rows.flatMap((row,side)=>row.events.map(e=>({...e,side})))
      .sort((a,b)=>a.frame-b.frame||severity[a.level]-severity[b.level])
    const extents=rows.flatMap(row=>row.extent||[])
    const [lo,hi]=extents.length?box(extents):[[-1,-1,-1],[1,1,1]]
    centre=mix(lo,hi,.5);anchor=null
    span=sub(hi,lo)
    $('frame').max=$('slider').max=count-1
    $('rate').textContent=clip.fps+' fps'
    $('filter').value='issues'
    language()
    if(initial){
      if(params.has('pair')&&pairs[+params.get('pair')])$('pair').value=params.get('pair')
      const kind=params.get('kind')
      if(kind==='all'||Object.hasOwn(levels,kind))$('filter').value=kind
      index()
    }
    seek(f)
  }
  function button(event,title,detail){
    const b=document.createElement('button'),small=document.createElement('small')
    b.textContent=title;b.className=event.level
    small.textContent=detail;b.appendChild(small)
    b.onclick=()=>{
      stop()
      const previous=$('view').value
      $('view').value=event.view
      if($('second').value===$('view').value)$('second').value=previous
      seek(event.frame,event)
    }
    return b
  }
  function index(){
    byFrame=new Map()
    for(const e of items)if(matches(e)){
      if(!byFrame.has(e.frame))byFrame.set(e.frame,[])
      byFrame.get(e.frame).push(e)
    }
    $('frames').replaceChildren();$('ticks').replaceChildren()
    for(const [f,list] of byFrame){
      const e=list[0],tick=document.createElement('i')
      tick.className=e.level;tick.style.left=100*f/Math.max(1,count-1)+'%'
      $('ticks').appendChild(tick)
      const b=button(e,'F'+f+' · '+text(e.kind)+(list.length>1?'  +'+(list.length-1):''),
        [models[e.side].name,...(e.parts||[])].join(' / '))
      b.dataset.frame=f
      $('frames').appendChild(b)
    }
    $('earlier').disabled=$('later').disabled=!byFrame.size
    if(!byFrame.size)$('frames').textContent=text('empty')
  }
  function details(){
    const list=byFrame.get(frame)||[]
    $('summary').textContent=text('current')+' F'+frame+' · '+list.length
    $('hits').replaceChildren()
    for(const e of list){
      const info=[]
      if(e.reason)info.push(text(e.reason))
      if(e.parts?.length)info.push(e.parts.join(' / '))
      if(e.faces)info.push(text('faces')+' '+e.faces.join(' / '))
      if(e.front)info.push(text('front')+' '+e.front)
      if(e.from!=null)info.push('F'+e.from+' → F'+frame)
      for(const k of ['length','distance','gap'])if(e[k]!=null)info.push(text(k)+' '+Number(e[k].toPrecision(5)))
      if(e.axis)info.push(e.axis+' '+e.value.toPrecision(5))
      if(e.slot!=null)info.push('M'+e.slot+'['+e.element+']')
      if(e.rule!=null){
        const {a,b}=pairs[e.rule]
        info.push(text('rule')+' '+a+' / '+b)
      }
      const b=button(e,models[e.side].name+' · '+text(e.kind)+' · '+e.view+'°',info.join(' · '))
      b.setAttribute('aria-current',String(active===e))
      $('hits').appendChild(b)
    }
    if(!list.length)$('hits').textContent=text('none')
    const old=$('frames').querySelector('[aria-current=true]')
    if(old)old.removeAttribute('aria-current')
    const current=$('frames').querySelector('[data-frame="'+frame+'"]')
    if(current){
      current.setAttribute('aria-current','true')
      const y=current.getBoundingClientRect(),list=$('frames').getBoundingClientRect()
      if(!playing&&(y.top<list.top||y.bottom>list.bottom))$('frames').scrollTop+=y.top-list.top
    }
  }
  function paint(){
    const scenes=models.map(({parts},i)=>rows[i].skipped.includes(frame)?null:
      worldParts(parts,(clip.tracks[i]??clip.tracks[0])[frame]))
    if(active?.segment)anchor=mix(...active.segment,.5)
    else if(active?.parts?.length){
      const pts=scenes[active.side]?.filter(p=>active.parts.includes(p.name)).flatMap(p=>p.points)
      if(pts?.length)anchor=mix(...box(pts),.5)
    }
    const zoom=$('zoom').checked,mark=$('mark').checked
    panels.forEach((panel,i)=>{
      for(const [j,canvas] of panel.querySelectorAll('canvas').entries()){
        const angle=+$(j?'second':'view').value
        const w=Math.max(1,Math.round(canvas.clientWidth*2)),h=Math.max(1,Math.round(canvas.clientHeight*2))
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
        canvas.nextElementSibling.textContent=angle+'° · F'+frame
        const scale=.88*Math.min(w/Math.hypot(span[0],span[2]),h/span[1])
        raster(canvas,scenes[i],angle,zoom&&anchor?anchor:centre,(zoom?3:1)*(Number.isFinite(scale)?scale:1),
          mark?active?.parts:null,mark&&active?.side===i&&active.segment,text('noPose'))
      }
    })
    if(!playing){
      const query=new URLSearchParams({lang:$('lang').value,action:clip.action,frame,
        view:$('view').value,second:$('second').value,zoom:+zoom,kind:$('filter').value,pair:$('pair').value})
      try{history.replaceState(null,'','#'+query)}catch{}
    }
  }
  function seek(f,event){
    frame=Number.isFinite(f)?Math.max(0,Math.min(count-1,Math.round(f))):0
    active=event??byFrame.get(frame)?.[0]
    $('frame').value=$('slider').value=frame
    $('time').textContent='F'+frame+' / '+(count-1)+' · '+Number((rows[0].start+frame/clip.fps).toFixed(5))+' s'
    $('prev').disabled=!frame;$('next').disabled=frame===count-1
    details();paint()
  }
  function stop(){
    playing=false;cancelAnimationFrame(raf)
    $('play').textContent=text('play')
  }
  function toggle(){
    if(playing){stop();paint();return}
    if(frame===count-1)seek(0)
    const start=performance.now(),base=frame
    playing=true;$('play').textContent=text('pause')
    function step(time){
      const next=base+Math.floor(Math.max(0,time-start)*clip.fps/1000)
      if(next>=count){stop();seek(count-1);return}
      if(next!==frame)seek(next)
      raf=requestAnimationFrame(step)
    }
    raf=requestAnimationFrame(step)
  }
  function save(ext,content){
    const a=document.createElement('a')
    a.download='report.'+ext;a.href=URL.createObjectURL(new Blob([content],{type:ext==='json'?'application/json':'text/csv'}))
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  $('csv').onclick=()=>save('csv',inspectionCSV(reports))
  $('json').onclick=()=>save('json',JSON.stringify(reports)+'\n')
  $('action').onchange=()=>{stop();load(0)}
  $('lang').onchange=()=>{language();seek(frame)}
  $('filter').onchange=$('pair').onchange=()=>{index();seek(frame)}
  for(const id of ['view','second'])$(id).onchange=()=>{
    if(views.length>1&&$('view').value===$('second').value)
      $(id==='view'?'second':'view').value=views.find(y=>y!==+$(id).value)
    paint()
  }
  for(const id of ['mark','zoom'])$(id).onchange=paint
  $('frame').onchange=()=>{stop();seek(+$('frame').value)}
  $('slider').oninput=()=>{stop();seek(+$('slider').value)}
  $('play').onclick=toggle
  for(const d of [-1,1]){
    $(d<0?'prev':'next').onclick=()=>{stop();seek(frame+d)}
    $(d<0?'earlier':'later').onclick=()=>{
      stop()
      const frames=[...byFrame.keys()]
      if(d<0)frames.reverse()
      const f=frames.find(x=>(x-frame)*d>0)??frames[0]
      if(f!=null)seek(f)
    }
  }
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.target.matches('input,select'))return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){stop();seek(frame+(e.key==='ArrowLeft'?-1:1))}
    else if(e.code==='Space'&&!e.target.matches('button'))toggle()
    else return
    e.preventDefault()
  })
  load(Number(params.get('frame')??focus.frame??0),true)
  new ResizeObserver(paint).observe($('compare'))
}
openInspection()
