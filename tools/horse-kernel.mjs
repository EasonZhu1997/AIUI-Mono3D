// The snapshot owns its scene, but must use the released shared-memory rasterizer.
const slot=/preparePasture\(scene,bytes\('([A-Za-z0-9+/=]+)'\)\)/g
export function syncHorse(html,kernel){
  const matches=[...html.matchAll(slot)]
  if(matches.length!==1)throw Error('Expected one horse kernel')
  const module=new WebAssembly.Module(kernel)
  const imports=WebAssembly.Module.imports(module)
  if(imports.length!==1||imports[0].kind!=='memory'||imports[0].module!=='env'||imports[0].name!=='memory')
    throw Error('Unexpected kernel memory contract')
  // A raw compiler build used to overwrite the horse data at 10000..10023.
  const memory=new WebAssembly.Memory({initial:173,maximum:173})
  const guard=new Uint8Array(memory.buffer,0,65536)
  guard.fill(0xa5)
  const {begin,draw,finish}=new WebAssembly.Instance(module,{env:{memory}}).exports
  if(!guard.every(v=>v===0xa5)||begin?.length!==3||draw?.length!==20||finish?.length!==3)
    throw Error('Unsafe shared memory or incompatible renderer')
  return html.replace(slot,()=>"preparePasture(scene,bytes('"+kernel.toString('base64')+"'))")
}
