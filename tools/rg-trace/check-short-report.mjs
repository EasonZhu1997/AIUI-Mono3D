// Exercise every panel of the locally generated report with networking off.
import {pathToFileURL} from 'node:url'
import {withBrowser} from '../gym-stats-bench.mjs'

const [file,...extra]=process.argv.slice(2)
if(!file||extra.length)throw Error('node tools/rg-trace/check-short-report.mjs <trusted local.html>')

function verify(){
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  const $=q=>document.querySelector(q)
  const all=q=>[...document.querySelectorAll(q)]
  const data=JSON.parse($('#capture').textContent)
  const rows=all('tbody button')
  check(data.windows.length===32&&rows.length===32&&$('select').length===18,'report roster')
  check(!/NaN|Infinity|undefined/.test(document.body.innerText),'invalid value')
  let active=0,missing=0
  for(const [i,button] of rows.entries()){
    button.click()
    const w=data.windows[i],a=w.app
    check($('#title').textContent.startsWith(w.tag+' · '),'wrong tag')
    check(document.documentElement.scrollWidth===innerWidth,'page overflow')
    const rate=(w.sf.count/w.duration).toFixed(3),interval=w.sf.intervalHz.toFixed(3)
    const cells=button.closest('tr').cells
    check(all('#cards strong')[3].textContent===rate&&cells[6].textContent===rate,'fixed window')
    check(interval===w.sf.fps.toFixed(3)&&cells[7].textContent===interval,'first-to-last interval')
    check($('#system').textContent.includes(interval),'first-to-last detail')
    check($('#app').hidden===!a,'missing application')
    const cpu=$('#process-index')
    cpu.value=cpu.max
    cpu.dispatchEvent(new Event('input'))
    const displayed=$('#process output').textContent
    check(displayed===w.cpu.intervals.at(-1).pct.toFixed(2),'CPU interval '+i+' measured '+displayed+' expected '+w.cpu.intervals.at(-1).pct.toFixed(2))
    check(+$('#layer-index').value===0,'synchronized independent clocks')
    if(!a){
      check(all('#cards strong').slice(0,3).every(n=>n.textContent==='—'),'missing fields')
      missing++
      continue
    }
    active++
    $('#application-index').value=29
    $('#jump').click()
    const k=Math.floor(a.effective.from)
    check(+$('#application-index').value===k,'wrong worst window')
    const values=all('#application output').map(n=>n.textContent)
    check(values[2]===String(a.effective.per[k]),'wrong bin')
    check(values[5]===(a.raster95?.[k]?.toFixed(3)??'—'),'raster missingness')
    check(values[6]===(a.upload95?.[k]?.toFixed(3)??'—'),'upload missingness')
    if(w.mode==='gym')check(values[0]==='—'&&values[5]==='—'&&values[6]==='—','fabricated gym time')
  }
  check(active===28&&missing===4,'window count')
  $('select').value='R1'
  $('select').dispatchEvent(new Event('change'))
  $('#phases button:last-child').click()
  check($('#phases button:last-child').ariaPressed==='true','phase selection')
  check(!/NaN|Infinity|undefined/.test(document.body.innerText),'invalid text')
  return {width:innerWidth,active,layerOnly:missing}
}

const report=await withBrowser(async(product,load)=>load(pathToFileURL(file).href,null,async(call,evaluate)=>{
  const inspect=()=>evaluate('('+verify+')()')
  const desktop=await inspect()
  await call('Emulation.setDeviceMetricsOverride',{width:360,height:780,mobile:true,deviceScaleFactor:1})
  return {product,offline:true,desktop,mobile:await inspect()}
}))
console.log(JSON.stringify(report,null,2))
