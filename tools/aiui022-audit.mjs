// Static AIUI 0.22 compatibility audit for the page templates this package
// ships. It reads templates only and never runs a page or touches a device.
// Findings are facts about the sources, not about runtime behaviour.
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {join,relative} from 'node:path'
import {pathToFileURL} from 'node:url'

const skip=new Set(['node_modules','.git','.work','moon','reports','vendor'])

export function templates(root){
  const found=[]
  function walk(dir){
    for(const name of readdirSync(dir)){
      if(skip.has(name))continue
      const file=join(dir,name),info=statSync(file)
      if(info.isDirectory())walk(file)
      else if(name.endsWith('.ink.in'))found.push(file)
    }
  }
  walk(root)
  return found.sort()
}

// 0.22 made `<modal>`, `<model>`, `<box>`, `<plane>`, `<sphere>`, `<line>` and
// `<point>` built-in tags. A page that used one of these names as plain
// markup would change meaning.
const newTags=['modal','model','box','plane','sphere','line','point']
// 0.22 widened WXSS: combinators, :is/:where/:not/:has, @supports, nested
// calc and a selector-priority fix. Only simple selectors are known safe.
const riskyStyle=[
  [/!important/,'!important'],[/[+~](?=[^{}]*\{)/,'sibling combinator'],
  [/:(is|where|not|has|focus-within|nth-[a-z-]+)\b/,'new pseudo-class'],
  [/\bcalc\(|\bmin\(|\bmax\(|\bclamp\(/,'math function'],[/@supports|@media/,'at-rule'],
  [/animation|transition|perspective|transform/,'animation or transform']
]

// Templates that are 0.22-only on purpose. Their project pins engine >=0.22.0,
// so a 0.20/0.21 host refuses to install them and never reads the new tags.
// tools/aiui022-compat.test.mjs checks that the pin is still in place.
export const only022=new Set(['examples/native-3d/native.ink.in'])

export function auditTemplate(file,root=process.cwd()){
  const text=readFileSync(file,'utf8'),findings=[],name=relative(root,file)
  const exempt=only022.has(name)
  const add=(id,severity,message)=>findings.push({file:name,id,severity,message})
  const def=/<script def>([\s\S]*?)<\/script>/.exec(text)
  if(!def)add('definition','error','missing <script def>')
  else{
    let json
    try{json=JSON.parse(def[1])}catch{add('definition','error','definition is not JSON')}
    if(json){
      const description=json.description??json.navigationBarTitleText
      // AIX tool generation: a blank description blocks the fallback.
      if(typeof description!=='string'||!description.trim())
        add('description','error','description ?? navigationBarTitleText is blank')
      if('workers' in json)add('workers','error','removed workers field')
    }
  }
  const page=/<page>([\s\S]*?)<\/page>/.exec(text)?.[1]??''
  const style=/<style>([\s\S]*?)<\/style>/.exec(text)?.[1]??''
  if(exempt)add('exempt','info','0.22-only template, engine pinned >=0.22.0')
  for(const tag of exempt?[]:newTags)
    if(new RegExp('<'+tag+'[\\s>/]').test(page))add('tag','warning','uses the 0.22 built-in <'+tag+'>')
  for(const [pattern,label] of exempt?[]:riskyStyle)
    if(pattern.test(style))add('style','warning','WXSS uses '+label)
  // Declarations only: selectors in this package are single classes.
  for(const selector of exempt?[]:style.replace(/\{[^}]*\}/g,'{}').split('{}').map(s=>s.trim()).filter(Boolean))
    if(!/^\.[\w-]+(\s*,\s*\.[\w-]+)*$/.test(selector))add('selector','warning','non-class selector '+selector)
  const script=/<script setup>([\s\S]*?)<\/script>/.exec(text)?.[1]??''
  const setData=(script.match(/\.setData\(/g)??[]).length
  if(setData)add('setData','info',setData+' setData call site(s)')
  return findings
}

export function auditAll(root=process.cwd()){
  return templates(root).flatMap(file=>auditTemplate(file,root))
}

// The generators write the manifest. Audit what they write, not a copy.
export function auditManifest(config){
  const findings=[]
  const add=(id,severity,message)=>findings.push({id,severity,message})
  if('workers' in config)add('workers','error','removed workers field')
  if(config.permissions!==undefined&&!Array.isArray(config.permissions))add('permissions','error','permissions must be a list')
  // A 0.22-only API behind a capability test needs no engine bump.
  if(typeof config.engine==='string'&&/^>=0\.2[2-9]/.test(config.engine))
    add('engine','error','engine range excludes 0.20/0.21 hosts')
  return findings
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const findings=auditAll(new URL('../',import.meta.url).pathname)
  for(const f of findings)console.log(f.severity.padEnd(7),f.file,f.id,f.message)
  process.exit(findings.some(f=>f.severity==='error')?1:0)
}
