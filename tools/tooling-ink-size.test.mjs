import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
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
  // Comments are spans like tokens. Only trim the gaps outside them.
  // Keep this oracle independent of the fitter, including CRLF and padding.
  const expected=page([
    '/*! copyright */','// # source text','const message=`早上好',
    '    Hello ${2+2}','  ようこそ · Bienvenue $&`',
    '/* licence','    preserved */','const rx=/[ //]+/',
    "const text='first\\","    continued'",
    'export default {','message,rx,text,','test(){return','17}','}'
  ].join('\r\n'))+before.slice(small.length)
  assert.equal(after,expected)
  assert.equal(Buffer.byteLength(after),131047)
  // Execute just this fixture. Removing continuation spaces or joining the
  // newline after return would change its values despite valid JS syntax.
  const evaluate=input=>{
    const source=input.match(/<script setup>([\s\S]*?)<\/script>/)[1]
    const value=runInNewContext(source.replace('export default {','const result={')+'\nresult')
    return [value.message,value.rx.source,value.text,value.test()]
  }
  assert.deepEqual(evaluate(after),evaluate(before))
  assert.deepEqual(evaluate(after),['早上好\n    Hello 4\n  ようこそ · Bienvenue $&','[ //]+','first    continued',undefined])
  const exact=pad(small,limit+26)
  assert.equal(fitInkPage(exact,'exact'),pad(expected,limit))
  assert.throws(()=>fitInkPage(exact+' ','one over'),/131073 bytes exceeds 128 KiB/)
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
