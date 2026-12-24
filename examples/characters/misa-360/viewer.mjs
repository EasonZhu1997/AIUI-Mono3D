import {readFileSync} from 'node:fs'
const read=f=>readFileSync(new URL(f,import.meta.url))
export function viewer(eye=false,language="auto"){
  const wasm=read(eye?'../misa-eye-v3/misa-eye-v3.wasm':'misa360.wasm')
  return read('viewer.html.in').toString().replace('__VERSION__',JSON.parse(read('../../../package.json')).version).replace('/* LICENSE */',()=> '/*\n'+read('../../../LICENSE')+'*/')
    .replace('__EXTRA_CSS__',eye?`
h1,h1 span{letter-spacing:-.035em}
.metrics{gap:8px 14px;flex-wrap:wrap}
.metrics span{white-space:nowrap}
@media(max-width:810px){footer span{display:block}}
`:'')
    .replace('__TITLE__',eye?'Misa eye-v3':'Misa 360')
    .replace('__EDITION__',eye?'OPTIONAL':'360°')
    .replace('__VARIANT__',eye?'eye-v3':'360°')
    .replace('__LANG__',language)
    .replace('__LOGO__',()=>read('../../../assets/brand/mono3d-dark.svg').toString())
    .replace('__MARK__',read('../../../assets/brand/mark.svg').toString('base64'))
    .replace('__LABELS__',()=>read('ui.json').toString())
    .replace('__VERTICES__',eye?'869':'931')
    .replace('__MODULE__',()=> read('misa.js').toString().replace(/^export /gm,''))
    .replace('__BYTES__',()=>wasm.toString('base64'))
}
