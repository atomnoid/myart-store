// Run with node tests/shop.cjs. No network or real store database.
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path'),ts=require('typescript')
const {createHmac}=require('node:crypto')
const {NextRequest}=require('next/server')
const sql=new (require('@electric-sql/pglite').PGlite)()
Object.assign(process.env,{SUPABASE_URL:'https://mock.test',SUPABASE_SECRET_KEY:'mock',RAZORPAY_KEY_ID:'rzp_test_mock',RAZORPAY_KEY_SECRET:'mock',RAZORPAY_WEBHOOK_SECRET:'hooks',SITE_ORIGIN:'http://localhost:3000'})
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,file)
const {GET,POST}=require('../app/api/shop/route.ts')
const url=process.env.SITE_ORIGIN+'/api/shop'
let amount=4900
global.fetch=async (u,options)=>{
  if(u.endsWith('/rpc/drift_shop')){
    const {op,m,args}=JSON.parse(options.body)
    const result=await sql.query('select public.drift_shop($1,$2,$3) as data',[op,m,JSON.stringify(args)])
    return Response.json(result.rows[0].data)
  }
  if(u.includes('/object/sign/'))return Response.json({signedURL:'/object/sign/drift-files/All-3.zip?token=mock'})
  if(u.endsWith('/orders')){
    assert.equal(JSON.parse(options.body).amount,4900)
    return Response.json({id:'order_1'})
  }
  return Response.json({id:'pay_1',order_id:'order_1',amount,currency:'INR',status:'captured',captured:true})
}
const sig=(s,k='mock')=>createHmac('sha256',k).update(s).digest('hex')
async function run(){
  await sql.exec('create role anon; create role authenticated; create role service_role;')
  await sql.exec(fs.readFileSync('supabase/setup.sql','utf8'))
  const cookie=(await GET(new NextRequest(url))).headers.get('set-cookie').split(';')[0]
  const get=(suffix='')=>GET(new NextRequest(url+suffix,{headers:{cookie}}))
  const post=body=>POST(new NextRequest(url,{method:'POST',headers:{cookie,origin:process.env.SITE_ORIGIN},body:JSON.stringify({id:'all',...body})}))
  const hook=body=>POST(new NextRequest(url+'?webhook',{method:'POST',headers:{'x-razorpay-signature':sig(JSON.stringify(body),'hooks')},body:JSON.stringify(body)}))
  assert.equal((await get('?file=all')).status,403)
  assert.equal((await post({action:'rate',stars:5})).status,403)
  assert.equal((await post({action:'order',amount:1})).status,200)
  const verify={action:'verify',razorpay_order_id:'order_1',razorpay_payment_id:'pay_1',razorpay_signature:'bad'}
  assert.equal((await post(verify)).status,403)
  verify.razorpay_signature=sig('order_1|pay_1')
  amount=1
  assert.equal((await post(verify)).status,403)
  amount=4900
  assert.equal((await post(verify)).status,200)
  const event={event:'payment.captured',payload:{payment:{entity:{id:'pay_1',order_id:'order_1'}}}}
  assert.equal((await hook(event)).status,200)
  assert.equal((await get('?file=all')).headers.get('location'),'https://mock.test/storage/v1/object/sign/drift-files/All-3.zip?token=mock&download=All-3.zip')
  assert.equal((await GET(new NextRequest(url+'?file=all'))).status,403)
  await post({action:'rate',stars:4})
  await post({action:'rate',stars:5})
  const [all,night]=await (await get()).json()
  assert.equal(all.buyers,1)
  assert.equal(all.stars,5)
  assert.equal(night.owned,true)
  await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:'pay_1'}}}})
  await hook(event)
  assert.equal((await get('?file=all')).status,403)
  await sql.close()
  console.log('Shop checks passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
