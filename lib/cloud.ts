const base=process.env.SUPABASE_URL?.replace(/\/$/,'')
const key=process.env.SUPABASE_SECRET_KEY
export const configured=!!base && !!key
const m=process.env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')?'live':'test'

async function call(path:string,body:object){
  if(!base?.startsWith('https://') || !key) throw Error('Missing Supabase config')
  const res=await fetch(base+path,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!res.ok)throw Error('Storage request failed: '+res.status)
  return res.json()
}
export function db(op:string,args:object){
  return call('/rest/v1/rpc/drift_shop',{op,m,args})
}
async function sign(name:string){
  const data=await call('/storage/v1/object/sign/drift-files/'+name,{expiresIn:90})
  if(!data.signedURL?.startsWith('/object/sign/'))throw Error('Invalid download')
  const url=new URL(base+'/storage/v1'+data.signedURL)
  url.searchParams.set('download',name)
  return url.href
}
export function download(file:string){
  return file==='All-4'
    ?Promise.all(['All-4.part1','All-4.part2'].map(sign))
    :sign(file+'.zip')
}

// Start both signed requests before expiry. Forward chunks without buffering the archive.
export async function bundleStream(urls:string[]){
  const parts=await Promise.all(urls.map(url=>fetch(url,{cache:'no-store',redirect:'manual'})))
  if(parts.some(r=>r.status!==200||!r.body))throw Error('Bundle unavailable')
  const readers=parts.map(r=>r.body!.getReader())
  let index=0
  return new ReadableStream<Uint8Array>({
    async pull(controller){
      while(index<readers.length){
        const {value,done}=await readers[index].read()
        if(!done){controller.enqueue(value);return}
        index++
      }
      controller.close()
    },
    async cancel(){await Promise.allSettled(readers.map(r=>r.cancel()))}
  })
}
