import {createHash,createHmac} from 'node:crypto'
import {crc32} from 'node:zlib'
import manifest from '../lib/archives.json' with {type:'json'}
import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
const env=process.env
const origin='https://store.clouddrift-codes.workers.dev'
const api=origin+'/api/shop'
const storage=env.SUPABASE_URL.replace(/\/$/,'')+'/storage/v1/'
assert.match(storage,/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/$/)
const headers={apikey:env.SUPABASE_SECRET_KEY,'Content-Type':'application/json'}
async function check(name,fn){
  try{await fn(); console.log('OK',name)}
  catch(e){console.error('FAILED',name,e instanceof assert.AssertionError?'unexpected response':e.name);process.exitCode=1}
}
await check('Private bucket and file sizes',async()=>{
  const bucket=await fetch(storage+'bucket/drift-files',{headers})
  console.log('Storage status',bucket.status)
  assert.equal((await bucket.json()).public,false)
  const list=await fetch(storage+'object/list/drift-files',{headers,method:'POST',body:JSON.stringify({prefix:''})})
  const files=await list.json()
  for(const [name,entry] of Object.entries(manifest)){
    const data=await readFile(new URL('../private/'+name,import.meta.url))
    assert.deepEqual(entry,{size:data.length,crc:crc32(data),sha256:createHash('sha256').update(data).digest('hex')})
    await verify(name,data)
  }
  async function verify(name,data){
    console.log('Verifying',name)
    assert.equal(files.find(f=>f.name===name)?.metadata?.size,data.length)
    for(let attempt=1;attempt<=3;attempt++){
      try{return await compare(name,data)}
      catch(e){
        if(!(e instanceof TypeError)||attempt===3)throw e
        console.log('Retrying',name,e.cause?.code)
      }
    }
  }
  async function compare(name,data){
    const sign=await fetch(storage+'object/sign/drift-files/'+name,{headers,method:'POST',body:JSON.stringify({expiresIn:30})})
    const {signedURL}=await sign.json()
    assert.ok(signedURL?.startsWith('/object/sign/'))
    const url=new URL(storage.slice(0,-1)+signedURL)
    url.searchParams.set('download',name)
    const response=await fetch(url,{redirect:'error',headers:{origin}})
    assert.ok(['*',origin].includes(response.headers.get('access-control-allow-origin')))
    assert.ok(response.ok && data.equals(Buffer.from(await response.arrayBuffer())))
  }
})
await check('Webhook secret matches production',async()=>{
  const body=JSON.stringify({event:'drift.configuration.check'})
  const signature=createHmac('sha256',env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex')
  const response=await fetch(api+'?webhook=1',{method:'POST',body,headers:{'x-razorpay-signature':signature}})
  console.log('Webhook status',response.status)
  assert.equal((await response.json()).ignored,true)
})
if(process.argv.includes('--order'))for(const [id,amount] of Object.entries({vol01:19900,all:5900,moonbloom:2900,'pick-bloom-fireworks-moonbloom':4900}))await check('Unpaid order '+id,async()=>{
  const res=await fetch(api)
  const cookie=res.headers.getSetCookie().find(s=>s.startsWith('__Host-drift='))?.split(';')[0]
  console.log('Secure cookie',!!cookie)
  assert.ok(cookie)
  const order=await fetch(api,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify({action:'order',id})})
  const data=await order.json()
  console.log('Checkout',order.status,data.error||'')
  assert.ok(data.amount===amount && data.key===env.RAZORPAY_KEY_ID && data.order_id?.startsWith('order_'))
  const lookup=await fetch('https://api.razorpay.com/v1/orders/'+data.order_id,{headers:{Authorization:'Basic '+Buffer.from(data.key+':'+env.RAZORPAY_KEY_SECRET).toString('base64')}})
  const row=await lookup.json()
  assert.ok(row.amount===amount && row.currency==='INR' && row.status==='created')
})
