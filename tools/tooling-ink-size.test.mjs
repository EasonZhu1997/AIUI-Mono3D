import test from 'node:test'
import assert from 'node:assert/strict'
import {fitInkPage} from './bundle.mjs'

const limit=128*1024
const page=code=>'<script def>{"title":"演示 · Démo"}</script>\n<script setup>\n'+code+
  '\n</script>\n<page>\n   角度 · Angle · かくど · 方向\n</page>\n<style>\n  .a{width:1px}\n</style>'
const pad=(s,n)=>s+' '.repeat(n-Buffer.byteLength(s))

test('late Ink fitting only removes indentation between JS tokens',()=>{
  const code=[
    '/*! copyright */','// # source text','  const message=`早上好',
    '    Hello ${2+2}','  ようこそ · Bienvenue $&`',
    '  /* licence','    preserved */','  const rx=/[ //]+/',
    "  const text='first\\","    continued'",
    '  export default {','    message,rx,text,', '    test(){return','      17}', '  }'
  ].join('\r\n')
  const small=page(code)
  assert.equal(fitInkPage(small,'small'),small)
  const before=pad(small,limit+1)
  const after=fitInkPage(before,'near')
  assert.equal(after,before.replace('    message,rx,text,','message,rx,text,')
    .replace('  const text','const text').replace('  export default','export default')
    .replace('    test(){return','test(){return').replace('      17}','17}').replace('  }\n</script>','}\n</script>'))
  assert.equal(after.split('\n').length,before.split('\n').length)
  assert.equal(fitInkPage(after,'repeat'),after)
})

test('UTF-8 includes markup and trailing bytes, unshrinkable pages fail at limit + 1',()=>{
  const filled=pad(page('export default {}'),limit)
  assert.equal(fitInkPage(filled,'boundary'),filled)
  for(const extra of [' ','🎬','速','é','\n'])assert.throws(()=>fitInkPage(filled+extra,'overflow'),/128 KiB/)
  assert.throws(()=>fitInkPage(filled+page('export default {}'),'duplicate'),/boundaries/)
  assert.throws(()=>fitInkPage(filled.replace('export','export (  '),'invalid'),SyntaxError)
})
