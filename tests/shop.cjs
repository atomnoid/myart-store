// Run with node tests/shop.cjs. No network or real store database.
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path'),ts=require('typescript')
const {createHmac}=require('node:crypto')
const {NextRequest}=require('next/server')
const sql=new (require('@electric-sql/pglite').PGlite)()
Object.assign(process.env,{PAYPAL_MODE:'sandbox',PAYPAL_SANDBOX_CLIENT_ID:'sandbox',PAYPAL_SANDBOX_CLIENT_SECRET:'mock',PAYPAL_SANDBOX_WEBHOOK_ID:'testhook'})
Object.assign(process.env,{SUPABASE_URL:'https://mock.test',SUPABASE_SECRET_KEY:'mock',RAZORPAY_KEY_ID:'rzp_test_mock',RAZORPAY_KEY_SECRET:'mock',RAZORPAY_WEBHOOK_SECRET:'hooks',SITE_ORIGIN:'http://localhost:3000'})
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,file)
const {GET,POST}=require('../app/api/shop/route.ts')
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
  if(u.includes('token=mock'))return new Response(u.includes('part1')?'first':'second')
  if(u.includes('/object/sign/'))return Response.json({signedURL:'/object/sign/drift-files/'+u.split('/').pop()+'?token=mock'})
  if(u.endsWith('/orders')){
    assert.equal(JSON.parse(options.body).amount,amount)
    return Response.json({id:'order_'+number,amount,currency:'INR'})
  }
  return Response.json({id:'pay_'+number,order_id:'order_'+number,amount,currency:'INR',status:'captured',captured:true})
}
const sig=(s,k='mock')=>createHmac('sha256',k).update(s).digest('hex')
async function run(){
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
  assert.equal(archive.headers.get('Content-Disposition'),'attachment; filename="All-5.zip"')
  assert.equal(await archive.text(),'firstsecond')
  assert.equal((await get('?file=newyear')).status,303)
  assert.equal((await GET(new NextRequest(url+'?file=all'))).status,403)
  await post({action:'rate',stars:4})
  await post({action:'rate',stars:5})
  const [all,fireworks,newyear,night]=await (await get()).json()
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
  for(const [id,file] of [['fireworks','Fireworks'],['newyear','new%20year%20source%20code'],['night','Night-Wings'],['bloom','ASCII-Bloom'],['snow','December-Snow']]){
    number++
    assert.equal((await post({action:'order',id})).status,200)
    const payment={id:'pay_'+number,order_id:'order_'+number}
    assert.equal((await hook({event:'order.paid',payload:{payment:{entity:payment}}})).status,200)
    assert.ok((await get('?file='+id)).headers.get('location').includes(file+'.zip'))
    assert.equal((await get('?file=all')).status,403)
    assert.equal((await post({action:'rate',id,stars:4})).status,200)
  }
  const ppHook=(event,signature='valid')=>POST(new NextRequest(url+'?webhook=paypal',{method:'POST',headers:{
    'paypal-transmission-id':'test','paypal-transmission-time':'test','paypal-transmission-sig':signature,
    'paypal-cert-url':'https://api.sandbox.paypal.com/test','paypal-auth-algo':'SHA256withRSA'
  },body:JSON.stringify(event)}))
  for(const [id,value] of [['fireworks','1.49'],['newyear','1.49'],['night','1.49'],['all','4.49'],['vol01','7.99']]){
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
    assert.equal((await get('?file='+id)).status,id==='all'?200:303)
    assert.equal((await get('?file='+(id==='vol01'?'night':'vol01'))).status,403)
    const capture=unit.payments.captures[0].id
    assert.equal((await ppHook({event_type:'PAYMENT.CAPTURE.REFUNDED',resource:{links:[{rel:'up',href:'https://api.sandbox.paypal.com/v2/payments/captures/'+capture}]}})).status,200)
    await ppHook(event)
    assert.equal((await get('?file='+id)).status,403)
  }
  assert.equal(captures,5)
  await sql.close()
  console.log('Shop checks passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
