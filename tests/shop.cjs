// Run with node tests/shop.cjs. No network or real store database.
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path'),ts=require('typescript')
const {createHmac,createHash}=require('node:crypto')
const {NextRequest}=require('next/server')
const sql=new (require('@electric-sql/pglite').PGlite)()
Object.assign(process.env,{PAYPAL_MODE:'sandbox',PAYPAL_SANDBOX_CLIENT_ID:'sandbox',PAYPAL_SANDBOX_CLIENT_SECRET:'mock',PAYPAL_SANDBOX_WEBHOOK_ID:'testhook'})
Object.assign(process.env,{SUPABASE_URL:'https://mock.test',SUPABASE_SECRET_KEY:'mock',RAZORPAY_KEY_ID:'rzp_test_mock',RAZORPAY_KEY_SECRET:'mock',RAZORPAY_WEBHOOK_SECRET:'hooks',SITE_ORIGIN:'http://localhost:3000'})
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file)
const {GET,POST}=require('../app/api/shop/route.ts')
const {singles,trios,trioId,contents,availableForTrio}=require('../lib/products.ts')
const {prepareBundle,PurchaseRequired}=require('../lib/prepare-bundle.ts')
const manifest=require('../lib/archives.json')
const fixture=name=>Buffer.from('PK\x03\x04'+name)
for(const item of singles){
  const name=item.file+'.zip'
  assert.ok(manifest[name].size>0)
  const bytes=fixture(name)
  manifest[name]={size:bytes.length,crc:require('node:zlib').crc32(bytes),sha256:createHash('sha256').update(bytes).digest('hex')}
}
async function checkArchive(response,id){
  assert.equal(response.status,200)
  const data=Buffer.from(await response.arrayBuffer())
  assert.equal(Number(response.headers.get('content-length')),data.length)
  const files=contents(id).map(p=>p.file+'.zip')
  const end=data.length-22
  assert.equal(data.readUInt32LE(end),0x06054b50)
  assert.equal(data.readUInt16LE(end+10),files.length)
  let pos=data.readUInt32LE(end+16)
  for(const file of files){
    assert.equal(data.readUInt32LE(pos),0x02014b50)
    const entry=data.readUInt32LE(pos+42)
    assert.equal(data.readUInt32LE(entry),0x04034b50)
    assert.equal(data.subarray(pos+46,pos+46+file.length).toString(),file)
    const start=entry+30+file.length
    assert.equal(data.subarray(entry+30,start).toString(),file)
    assert.deepEqual(data.subarray(start,start+fixture(file).length),fixture(file))
    assert.equal(data.readUInt32LE(pos+16),manifest[file].crc)
    pos+=46+file.length
  }
  assert.equal(pos,end)
  return data
}
const url=process.env.SITE_ORIGIN+'/api/shop'
let amount=5900
let number=1
let ppOrder, ppIndex=0, captures=0
global.fetch=async (u,options)=>{
  if(u.startsWith('https://api-m.sandbox.paypal.com/')){
    if(u.endsWith('/token'))return Response.json({access_token:'mock'})
    if(u.endsWith('/verify-webhook-signature'))return Response.json({verification_status:JSON.parse(options.body).transmission_sig==='valid'?'SUCCESS':'FAILURE'})
    if(u.endsWith('/checkout/orders')){
      ppOrder={...JSON.parse(options.body),id:'ORDER00000000000'+(++ppIndex),status:'APPROVED'}
      return Response.json({id:ppOrder.id,links:[{rel:'payer-action',href:'https://www.sandbox.paypal.com/checkoutnow?token='+ppOrder.id}]})
    }
    if(u.endsWith('/capture')){
      captures++
      ppOrder.status='COMPLETED'
      const unit=ppOrder.purchase_units[0]
      unit.payments={captures:[{id:'CAPTURE00000000'+ppIndex,status:'COMPLETED',amount:{...unit.amount}}]}
    }
    return Response.json(ppOrder)
  }
  if(u.endsWith('/rpc/drift_shop')){
    const {op,m,args}=JSON.parse(options.body)
    const result=await sql.query('select public.drift_shop($1,$2,$3) as data',[op,m,JSON.stringify(args)])
    return Response.json(result.rows[0].data)
  }
  if(u.includes('token=mock')){
    const bytes=fixture(decodeURIComponent(new URL(u).pathname.split('/').pop()))
    return new Response(bytes,{headers:{'content-length':String(bytes.length)}})
  }
  if(u.includes('/object/sign/'))return Response.json({signedURL:'/object/sign/drift-files/'+u.split('/').pop()+'?token=mock'})
  if(u.endsWith('/orders')){
    assert.equal(JSON.parse(options.body).amount,amount)
    return Response.json({id:'order_'+number,amount,currency:'INR'})
  }
  return Response.json({id:'pay_'+number,order_id:'order_'+number,amount,currency:'INR',status:'captured',captured:true})
}
const sig=(s,k='mock')=>createHmac('sha256',k).update(s).digest('hex')
async function run(){
  assert.deepEqual(availableForTrio([]),singles)
  assert.deepEqual(availableForTrio([{id:'vol01',owned:true}]),singles)
  assert.deepEqual(availableForTrio([{id:'all',owned:true}]),[])
  for(const trio of trios){
    assert.deepEqual(availableForTrio([{id:trio.id,owned:true}]),singles.filter(p=>!trio.items.includes(p)))
  }
  await sql.exec('create role anon; create role authenticated; create role service_role;')
  await sql.exec(fs.readFileSync('supabase/setup.sql','utf8'))
  let cookie=(await GET(new NextRequest(url))).headers.get('set-cookie').split(';')[0]
  const get=(suffix='')=>GET(new NextRequest(url+suffix,{headers:{cookie}}))
  const post=(body,origin=process.env.SITE_ORIGIN)=>POST(new NextRequest(url,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify({id:'all',...body})}))
  const hook=body=>POST(new NextRequest(url+'?webhook',{method:'POST',headers:{'x-razorpay-signature':sig(JSON.stringify(body),'hooks')},body:JSON.stringify(body)}))
  assert.equal((await get('?file=all')).status,403)
  assert.equal((await post({action:'order'},'https://other.test')).status,403)
  assert.equal((await POST(new NextRequest(url+'?webhook=1',{method:'POST',body:'{}'}))).status,403)
  assert.equal((await post({action:'rate',stars:6})).status,400)
  assert.equal((await post({action:'rate',stars:5})).status,403)
  assert.equal((await post({action:'order',amount:1})).status,200)
  const verify={action:'verify',razorpay_order_id:'order_1',razorpay_payment_id:'pay_1',razorpay_signature:'bad'}
  assert.equal((await post(verify)).status,403)
  verify.razorpay_signature=sig('order_1|pay_1')
  assert.equal((await post({...verify,id:'night'})).status,403)
  amount=1
  assert.equal((await post(verify)).status,403)
  amount=5900
  assert.equal((await post(verify)).status,200)
  const event={event:'payment.captured',payload:{payment:{entity:{id:'pay_1',order_id:'order_1'}}}}
  assert.equal((await hook(event)).status,200)
  const archive=await get('?file=all')
  assert.equal(archive.headers.get('Content-Disposition'),'attachment; filename="All-6.zip"')
  const original=await checkArchive(archive,'all')
  const normalFetch=global.fetch
  try{
    for(const [file,status] of [['Moonbloom.zip',503],['new%20year%20source%20code.zip',200],['December-Snow.zip',200]]){
      global.fetch=(u,options)=>u.includes(file)&&u.includes('token=mock')?
        new Response('',{status,headers:{'content-length':'0'}}):normalFetch(u,options)
      const failed=await get('?file=all')
      assert.equal(failed.status,503)
      assert.equal(failed.headers.has('content-disposition'),false)
    }
    const attempts={}
    global.fetch=async u=>{
      const item=singles.find(p=>u==='/api/shop?file='+p.id)
      attempts[item.id]=(attempts[item.id]||0)+1
      const bytes=fixture(item.file+'.zip')
      if(item.id==='moonbloom'&&attempts[item.id]===1)return new Response('')
      if(item.id==='night'&&attempts[item.id]===1)bytes[6]^=1
      return new Response(bytes)
    }
    const build=()=>prepareBundle('all',new AbortController().signal,()=>{})
    const verified=await build()
    assert.deepEqual(Buffer.from(await verified.arrayBuffer()),original)
    assert.deepEqual(attempts,{moonbloom:2,fireworks:1,newyear:1,night:2,bloom:1,snow:1})
    global.fetch=async()=>new Response('',{status:403})
    await assert.rejects(build(),PurchaseRequired)
    global.fetch=async()=>new Response('short')
    await assert.rejects(build(),/Incomplete file/)
  }finally{global.fetch=normalFetch}
  assert.equal((await get('?file=moonbloom')).status,303)
  assert.equal((await get('?file=newyear')).status,303)
  assert.equal((await GET(new NextRequest(url+'?file=all'))).status,403)
  await post({action:'rate',stars:4})
  await post({action:'rate',stars:5})
  const [all,moonbloom,fireworks,newyear,night]=await (await get()).json()
  assert.equal(availableForTrio(await (await get()).json()).length,0)
  assert.equal(moonbloom.owned,true)
  assert.equal(all.buyers,1)
  assert.equal(all.stars,5)
  assert.equal(night.owned,true)
  assert.equal(newyear.owned,true)
  assert.equal(fireworks.owned,true)
  assert.equal((await get('?file=fireworks')).status,303)
  assert.equal((await get('?file=vol01')).status,403)
  assert.equal((await post({action:'rate',id:'vol01',stars:5})).status,403)
  assert.equal((await (await get()).json()).find(x=>x.id==='vol01').owned,false)
  await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:'pay_1'}}}})
  await hook(event)
  assert.equal((await get('?file=all')).status,403)
  amount=19900
  number++
  const offer=await post({action:'order',id:'vol01',amount:2900,price:29})
  assert.equal((await offer.json()).amount,19900)
  const packPayment={id:'pay_2',order_id:'order_2'}
  const packEvent={event:'payment.captured',payload:{payment:{entity:packPayment}}}
  amount=2900
  assert.equal((await hook(packEvent)).status,403)
  assert.equal((await get('?file=vol01')).status,403)
  amount=19900
  assert.equal((await hook(packEvent)).status,200)
  assert.ok((await get('?file=vol01')).headers.get('location').includes('Creative-Coding-Vol-01.zip'))
  assert.equal((await get('?file=night')).status,403)
  assert.equal((await get('?file=all')).status,403)
  amount=2900
  for(const [id,file] of [['moonbloom','Moonbloom'],['fireworks','Fireworks'],['newyear','new%20year%20source%20code'],['night','Night-Wings'],['bloom','ASCII-Bloom'],['snow','December-Snow']]){
    number++
    assert.equal((await post({action:'order',id})).status,200)
    const payment={id:'pay_'+number,order_id:'order_'+number}
    assert.equal((await hook({event:'order.paid',payload:{payment:{entity:payment}}})).status,200)
    assert.ok((await get('?file='+id)).headers.get('location').includes(file+'.zip'))
    assert.equal((await get('?file=all')).status,403)
    assert.equal((await post({action:'rate',id,stars:4})).status,200)
  }
  assert.equal(new Set(trios.map(t=>t.id)).size,20)
  assert.ok(trios.every(t=>new Set(t.items.map(p=>p.id)).size===3 && t.price===49 && t.usdCents===349))
  const id=trioId(['snow','moonbloom','bloom'])
  assert.equal((await post({action:'order',id})).status,400) // already owns these
  cookie=(await GET(new NextRequest(url))).headers.get('set-cookie').split(';')[0]
  for(const items of [['moonbloom'],['snow','night'],['night','night','snow'],['all','moonbloom','snow'],['vol01','bloom','night'],['snow','night','bloom','newyear']]){
    for(const action of ['order','paypal-order'])assert.equal((await post({id:trioId(items),action})).status,400)
  }
  amount=4900
  number++
  const order=await post({action:'order',id,amount:1,items:['all']})
  assert.equal((await order.json()).amount,4900)
  const proof={action:'verify',id,razorpay_order_id:'order_'+number,razorpay_payment_id:'pay_'+number,razorpay_signature:sig('order_'+number+'|pay_'+number)}
  const different=trioId(['bloom','night','snow'])
  assert.equal((await post({...proof,id:different})).status,403)
  assert.equal((await get('?file='+id)).status,403)
  assert.equal((await post(proof)).status,200)
  assert.equal((await post(proof)).status,200)
  const stats=await (await get()).json()
  assert.equal(availableForTrio(stats).length,3)
  assert.deepEqual(stats.filter(p=>p.owned).map(p=>p.id).sort(),[id,'moonbloom','snow','bloom'].sort())
  for(const p of singles)assert.equal((await get('?file='+p.id)).status,['moonbloom','snow','bloom'].includes(p.id)?303:403)
  for(const other of ['all','vol01',different])assert.equal((await get('?file='+other)).status,403)
  assert.equal((await post({action:'order',id:different})).status,400)
  await checkArchive(await get('?file='+id),id)
  assert.equal((await post({action:'rate',id,stars:5})).status,200)
  await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:'pay_'+number}}}})
  assert.equal((await get('?file='+id)).status,403)
  assert.equal((await get('?file=moonbloom')).status,403)
  const ppHook=(event,signature='valid')=>POST(new NextRequest(url+'?webhook=paypal',{method:'POST',headers:{
    'paypal-transmission-id':'test','paypal-transmission-time':'test','paypal-transmission-sig':signature,
    'paypal-cert-url':'https://api.sandbox.paypal.com/test','paypal-auth-algo':'SHA256withRSA'
  },body:JSON.stringify(event)}))
  for(const [id,value] of [[different,'3.49'],['moonbloom','1.49'],['fireworks','1.49'],['newyear','1.49'],['night','1.49'],['all','4.49'],['vol01','7.99']]){
    cookie=(await GET(new NextRequest(url))).headers.get('set-cookie').split(';')[0]
    assert.equal((await post({action:'paypal-order',id,amount:1})).status,200)
    const unit=ppOrder.purchase_units[0]
    assert.deepEqual(unit.amount,{currency_code:'USD',value})
    const finish=()=>post({action:'paypal-return',token:ppOrder.id})
    const original=cookie
    cookie='drift='+'a'.repeat(64)
    assert.equal((await finish()).status,409)
    cookie=original
    unit.amount.currency_code='INR'
    assert.equal((await finish()).status,409)
    unit.amount.currency_code='USD'
    unit.amount.value='0.01'
    assert.equal((await finish()).status,409)
    unit.amount.value=value
    const event={event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:ppOrder.id}}
    assert.equal((await ppHook(event,'bad')).status,403)
    assert.equal((await get('?file='+id)).status,403)
    if(id==='all')assert.equal((await ppHook(event)).status,200)
    assert.equal((await finish()).status,200)
    assert.equal((await finish()).status,200)
    if(id==='all'||id===different)await checkArchive(await get('?file='+id),id)
    else assert.equal((await get('?file='+id)).status,303)
    if(id===different){
      assert.equal((await get('?file=night')).status,303)
      assert.equal((await get('?file=moonbloom')).status,403)
    }
    assert.equal((await get('?file='+(id==='vol01'?'night':'vol01'))).status,403)
    const capture=unit.payments.captures[0].id
    assert.equal((await ppHook({event_type:'PAYMENT.CAPTURE.REFUNDED',resource:{links:[{rel:'up',href:'https://api.sandbox.paypal.com/v2/payments/captures/'+capture}]}})).status,200)
    await ppHook(event)
    assert.equal((await get('?file='+id)).status,403)
  }
  assert.equal(captures,7)
  await sql.close()
  console.log('Shop checks passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
