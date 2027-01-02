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
  return sign(file+'.zip')
}
