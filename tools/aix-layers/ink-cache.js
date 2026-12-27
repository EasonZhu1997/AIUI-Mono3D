// Optional structured message channel. Ink Web 0.21.1 exposes Page.postMessage
// and onMessage but its own OPFS does not survive a full host page reload.
export const cacheChannel='mono3d-actions/1'
export function encodeBody(data){
  let text=''
  for(let i=0;i<data.length;i+=4096)text+=String.fromCharCode(...data.subarray(i,i+4096))
  return btoa(text)
}
export function decodeBody(value,n){
  if(typeof value!=='string'||n<1||n>65536||value.length!==Math.ceil(n/3)*4)throw Error('Cache message size')
  const text=atob(value)
  if(text.length!==n)throw Error('Invalid cache message')
  const bytes=new Uint8Array(n)
  for(let i=0;i<n;i++)bytes[i]=text.charCodeAt(i)
  return bytes
}

export function inkCache(){
  const waiting=new Map()
  let session,post,id=0,closed=false
  function request(op,hash,data){
    return new Promise((resolve,reject)=>{
      if(!post||waiting.size>=6)throw Error('Cache channel unavailable')
      const key=++id
      const end=(error,value)=>{
        if(!waiting.delete(key))return
        clearTimeout(timer)
        if(!error)return resolve(value)
        const cause=Error('Host cache '+op+' failed')
        if(error==='ASSET_DIGEST')cause.code=error
        reject(cause)
      }
      const timer=setTimeout(()=>end(true),5000)
      waiting.set(key,end)
      try{post({channel:cacheChannel,session,id:key,op,hash,data})}
      catch{end(true)}
    })
  }
  function pressure(){for(const end of waiting.values())end(true)}
  const store={
    async get(hash,n){
      const data=await request('get',hash)
      return data===null?null:decodeBody(data,n)
    },
    put:(hash,bytes)=>request('put',hash,encodeBody(bytes)),
    usage:()=>request('usage'),
    stats:()=>({bytes:0,peak:0,pending:waiting.size}),
    pressure,
    dispose(){closed=true;post=null;pressure()}
  }
  return {
    get store(){return post?store:null},
    receive(page,{origin,data}){
      if(closed||origin!==cacheChannel||!data||typeof data.session!=='string')return
      if(!session&&data.op==='bind'&&typeof page.postMessage==='function'&&
         typeof atob==='function'&&typeof btoa==='function'){
        session=data.session
        post=message=>page.postMessage(message)
      }else if(data.session===session)waiting.get(data.id)?.(data.error,data.value)
    },
    dispose:store.dispose
  }
}
