// Build-time only. Standalone Ink and HTML scripts share a lexical scope:
// no module loader, eval or parser is shipped to the device.
import {readFileSync} from 'node:fs'
import {posix} from 'node:path'
import {Script} from 'node:vm'
import {parse} from './vendor/acorn/acorn.mjs'

function fail(file,node,message){
  const {line,column}=node.loc.start
  throw new SyntaxError(file+':'+line+':'+(column+1)+' '+message)
}

export function parseJS(source,file,sourceType='module'){
  try{return parse(source,{sourceType,ecmaVersion:'latest',locations:true})}
  catch(error){throw new SyntaxError(file+': '+error.message,{cause:error})}
}

// Walk syntax nodes only. Module-looking text in regexes, templates and
// comments must not alter dependency resolution or the generated script.
function walk(node,visit,parent,key){
  if(visit(node,parent,key)===false)return
  for(const [field,child] of Object.entries(node)){
    if(Array.isArray(child)){
      for(const item of child)if(item?.type)walk(item,visit,node,field)
    }else if(child?.type)walk(child,visit,node,field)
  }
}
function rejectLoader(file,node){
  if(node.type==='ImportExpression')fail(file,node,'dynamic import is unavailable offline')
  if(node.type==='MetaProperty'&&node.meta.name==='import')fail(file,node,'unsupported import.meta')
}
export function checkOfflineScript(source,file,sourceType,allowedImports=[]){
  const tree=parseJS(source,file,sourceType)
  walk(tree,node=>{
    rejectLoader(file,node)
    if(node.type==='ImportDeclaration'&&allowedImports.includes(node.source.value))return
    if(node.type==='ImportDeclaration'||node.source&&node.type.startsWith('Export'))
      fail(file,node,'unexpected module dependency '+node.source.value)
  })
  return tree
}

// Validate the fully assembled script. Concatenating two valid fragments
// can still create duplicate bindings in the shared page scope.
export function checkInlinePage(file,html,tag='<script>'){
  const match=html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i)
  if(!match||!match[0].startsWith(tag)||!match[1].trim()||
     html.match(/<\/?script\b/gi).length!==2)throw Error(file+': expected one inline '+tag)
  checkOfflineScript(match[1],file,tag==='<script>'?'script':'module')
  return match
}

function bindings(pattern,visit){
  if(!pattern)return
  switch(pattern.type){
    case 'Identifier':visit(pattern);break
    case 'RestElement':bindings(pattern.argument,visit);break
    case 'AssignmentPattern':bindings(pattern.left,visit);break
    case 'ArrayPattern':for(const el of pattern.elements)bindings(el,visit);break
    case 'ObjectPattern':
      for(const field of pattern.properties)bindings(field.value??field.argument,visit)
  }
}

function analyze(file,source){
  const tree=parseJS(source,file)
  const names=new Map(),imports=[],cuts=[]
  for(const node of tree.body){
    if(node.type==='ImportDeclaration'){
      const path=node.source.value
      if(!/^\.{1,2}\//.test(path)||/[\\?#\0]/.test(path)||node.attributes?.length||
         !node.specifiers.length||node.specifiers.some(s=>s.type!=='ImportSpecifier'||s.imported.type!=='Identifier'))
        fail(file,node,'expected a relative named import, got '+source.slice(node.start,node.end))
      const dependency=posix.join(posix.dirname(file),path)
      if(dependency.startsWith('../'))fail(file,node,'import outside source tree: '+path)
      imports.push({dependency,node})
      cuts.push([node.start,node.end,''])
    }else if(node.type==='ExportNamedDeclaration'){
      if(node.source)fail(file,node,'unsupported re-export from '+node.source.value)
      const decl=node.declaration
      if(decl){
        if(decl.type==='VariableDeclaration'){
          for(const {id} of decl.declarations)bindings(id,x=>names.set(x.name,x.name))
        }else names.set(decl.id.name,decl.id.name)
        cuts.push([node.start,decl.start,''])
      }else{
        for(const {local,exported} of node.specifiers){
          if(exported.type!=='Identifier'||exported.name==='default')fail(file,node,'expected named exports')
          names.set(exported.name,local.name)
        }
        cuts.push([node.start,node.end,''])
      }
    }else if(node.type.startsWith('Export'))fail(file,node,'unsupported '+node.type+' (use named exports)')
  }
  return {file,source,tree,names,imports,cuts}
}

// Rewrite references, never "const alias = value": that would freeze a
// mutable export. Reject ambiguous shadowing rather than silently capturing
// a different local. Properties, labels and shorthand names retain their keys.
function rewrite({file,source,tree,cuts},imports){
  const aliases=new Map([...imports].filter(([key,value])=>key!==value))
  const reserved=new Set([...aliases.keys(),...aliases.values()])
  function binding(id){
    if(reserved.has(id.name))fail(file,id,'binding shadows bundled alias: '+id.name)
  }
  function assigned(id){
    if(imports.has(id.name))fail(file,id,'assignment to imported binding '+id.name)
  }
  walk(tree,(node,parent,key)=>{
    rejectLoader(file,node)
    switch(node.type){
      case 'ImportDeclaration':return false
      case 'ExportSpecifier':return false
      case 'VariableDeclarator':bindings(node.id,binding);break
      case 'CatchClause':bindings(node.param,binding);break
      case 'FunctionDeclaration':case 'FunctionExpression':case 'ArrowFunctionExpression':
        for(const p of node.params)bindings(p,binding)
        // falls through
      case 'ClassDeclaration':case 'ClassExpression':if(node.id)binding(node.id);break
      case 'AssignmentExpression':case 'ForOfStatement':case 'ForInStatement':bindings(node.left,assigned);break
      case 'UpdateExpression':bindings(node.argument,assigned);break
      case 'Identifier':{
        const name=aliases.get(node.name)
        if(!name||key==='label'||((key==='key'||key==='property')&&!parent.computed))break
        const prefix=parent.shorthand?node.name+': ':''
        cuts.push([node.start,node.end,prefix+name])
      }
    }
  })
  let out='',offset=0
  for(const [start,end,value] of cuts.sort((a,b)=>a[0]-b[0])){
    // Keep line numbers stable for the optional development source map.
    out+=source.slice(offset,start)+value+'\n'.repeat(source.slice(start,end).split('\n').length-1)
    offset=end
  }
  return out+source.slice(offset)
}

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
export function bundleModules(files,optional=[],{load=read,onModule}={}){
  const inputs=[...files]
  const modules=new Map(),visiting=new Set(),done=new Set(),parts=[],vars=new Map()
  for(const file of inputs){
    if(!file||posix.normalize(file)!==file||file.startsWith('../')||posix.isAbsolute(file)||/[\\?#%\0]/.test(file))
      throw Error('Expected a repository-relative module path: '+file)
    if(modules.has(file))throw Error('Duplicate bundle input: '+file)
    const mod=analyze(file,load(file).replaceAll('\r\n','\n'))
    // The standalone host owns one private fragment. Load it through the
    // caller's reader only when this version declares that dependency.
    if(file==='lib/host-capabilities.js'&&!inputs.includes('lib/host-submit.js')&&
       mod.imports.some(it=>it.dependency==='lib/host-submit.js'))inputs.push('lib/host-submit.js')
    // Unlike let/const, two top-level var declarations can silently collapse
    // into a single binding when scripts are concatenated.
    for(const node of mod.tree.body){
      const decl=node.declaration??node
      if(decl.kind==='var')for(const {id} of decl.declarations)bindings(id,x=>{
        const owner=vars.get(x.name)
        if(owner&&owner!==file)fail(file,x,'var '+x.name+' also declared in '+owner)
        vars.set(x.name,file)
      })
    }
    modules.set(file,mod)
  }
  function emit(mod){
    const {file,imports,names}=mod
    if(done.has(file))return
    visiting.add(file)
    const locals=new Map()
    for(const {dependency,node} of imports){
      if(visiting.has(dependency))fail(file,node,'cyclic dependency on '+dependency)
      const target=modules.get(dependency)
      if(target)emit(target)
      for(const spec of node.specifiers){
        const name=spec.imported.name,local=spec.local.name,original=target?.names.get(name)
        if(!original&&(target||local!==name||!optional.includes(dependency+'#'+name)))
          fail(file,spec,'unresolved import: '+name+' from '+dependency)
        locals.set(local,original??name)
      }
    }
    for(const [key,name] of names)if(locals.has(name))names.set(key,locals.get(name))
    const part=rewrite(mod,locals)
    // An expression (including an IIFE after comments or imports) must not
    // continue a previous module's unterminated initializer.
    const first=mod.tree.body.find(n=>n.type!=='ImportDeclaration'&&!(n.type==='ExportNamedDeclaration'&&!n.declaration))
    onModule?.(file,mod.source,part)
    parts.push(parts.length&&first?.type==='ExpressionStatement'?';'+part:part)
    visiting.delete(file)
    done.add(file)
  }
  for(const mod of modules.values())emit(mod)
  const output=parts.join('\n')
  // A module parse also rejects duplicate top-level functions that classic
  // scripts silently overwrite. V8 checks compatibility with a classic host.
  const filename=files.join(', ')
  parseJS(output,filename)
  try{new Script(output,{filename})}
  catch(error){throw new SyntaxError(filename+': '+error.message,{cause:error})}
  return output
}

// Apply only to the final Ink page, after any source-anchored probes.
// Keep every line break, token (including template text) and comment.
// Removing leading space from raw lines would also edit multiline literals.
export function fitInkPage(page,file){
  const limit=128*1024
  if(Buffer.byteLength(page)<=limit-2048)return page
  const scripts=[...page.matchAll(/<script setup>([\s\S]*?)<\/script>/g)]
  if(scripts.length!==1||page.match(/<\/?script\b/gi)?.length!==4)
    throw Error(file+': invalid Ink script boundaries')
  const [match]=scripts,source=match[1]
  let code='',pos=0
  // Treat comments as intact spans too, so their neighbouring whitespace
  // can be trimmed without modifying comment text or multiline tokens.
  function emit(start,end){
    const gap=source.slice(pos,start)
    code+=/^\s*$/.test(gap)?gap.replace(/([\r\n\u2028\u2029])[ \t]+/g,'$1'):gap
    code+=source.slice(start,end)
    pos=end
  }
  parse(source,{sourceType:'module',ecmaVersion:'latest',
    onToken:({start,end})=>emit(start,end),onComment:(_,text,start,end)=>emit(start,end)})
  code+=source.slice(pos)
  parseJS(code,file)
  const from=match.index+'<script setup>'.length
  const output=page.slice(0,from)+code+page.slice(from+source.length)
  const size=Buffer.byteLength(output)
  if(size>limit)throw RangeError(file+': '+size+' bytes exceeds 128 KiB ('+limit+')')
  return output
}

// For standalone modules close to a byte limit, intern repeated, uncomputed
// field names only. Keep every property read, receiver and call in place.
// The optional goal can leave room for probes. Only 'needed' is mandatory.
export function shareMemberKeys(source,needed,goal=needed){
  const tree=parseJS(source,'Ink keys'),names=new Map(),used=new Set()
  walk(tree,node=>{
    if(node.type==='Identifier')used.add(node.name)
    if(node.type!=='MemberExpression'||node.computed||node.optional||node.property.type!=='Identifier')return
    const {start,end,name}=node.property
    if(!/^[A-Za-z_$][\w$]*$/.test(name)||source.slice(start-1,end)!=='.'+name)return
    if(!names.has(name))names.set(name,[])
    names.get(name).push([start-1,end])
  })
  // Use all two-character aliases before introducing a third character.
  const suffix='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$'
  let next=0,head='const '
  const patches=[]
  let saved=-head.length
  const cost=([key,sites])=>(key.length-3)*sites.length-key.length-6
  for(const [name,sites] of [...names].sort((a,b)=>cost(b)-cost(a))){
    let local
    do{
      local='$'+(next<suffix.length?suffix[next]:next.toString(36))
      next++
    }while(used.has(local))
    const value=local+'='+JSON.stringify(name)+','
    const gain=(name.length-local.length-1)*sites.length-value.length
    if(gain<=0)continue
    head+=value
    for(const [a,b] of sites)patches.push([a,b,'['+local+']'])
    saved+=gain
    if(saved>=needed&&saved>=goal)break
  }
  if(saved<=0||saved<needed)return source
  let result=head.slice(0,-1)+';',pos=0
  for(const [a,b,value] of patches.sort((a,b)=>a[0]-b[0])){
    result+=source.slice(pos,a)+value
    pos=b
  }
  return result+source.slice(pos)
}
