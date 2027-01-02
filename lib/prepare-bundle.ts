import {contents} from './products'
import {zipLayout} from './zip'

export class PurchaseRequired extends Error {}

// Fetch one paid item at a time. Each retry passes the normal cookie check and
// obtains a fresh signed URL. Never store the URL or purchase state locally.
async function readItem(id:string,size:number,sha256:string,signal:AbortSignal){
  const controller=new AbortController()
  const stop=()=>controller.abort()
  signal.addEventListener('abort',stop,{once:true})
  const timeout=setTimeout(stop,180000)
  try{
    const response=await fetch('/api/shop?file='+encodeURIComponent(id),{
      signal:controller.signal,cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer'
    })
    if(!response.redirected&&response.status===403)throw new PurchaseRequired()
    if(response.status!==200)throw Error('File unavailable')
    const blob=await response.blob()
    if(blob.size!==size)throw Error('Incomplete file')
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
    const hex=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
    if(hex!==sha256)throw Error('File verification failed')
    return blob
  }finally{
    clearTimeout(timeout)
    signal.removeEventListener('abort',stop)
  }
}

export async function prepareBundle(id:string,signal:AbortSignal,report:(text:string)=>void){
  const items=contents(id)
  if(items.length<2)throw Error('Invalid bundle')
  const layout=zipLayout(items.map(item=>item.file))
  const parts:BlobPart[]=[]
  for(const [index,item] of items.entries()){
    const entry=layout.entries[index]
    for(let attempt=0;attempt<3;attempt++){
      signal.throwIfAborted()
      report((attempt?'Retrying ':'Checking ')+(index+1)+' of '+items.length+' · '+item.name)
      try{
        const file=await readItem(item.id,entry.size,entry.sha256,signal)
        parts.push(entry.header,file)
        break
      }catch(error){
        if(signal.aborted||error instanceof PurchaseRequired||attempt===2)throw error
        await new Promise(resolve=>setTimeout(resolve,750*(attempt+1)))
      }
    }
  }
  signal.throwIfAborted()
  const zip=new Blob([...parts,...layout.trailer],{type:'application/zip'})
  if(zip.size!==layout.size)throw Error('Unexpected bundle size')
  return zip
}
