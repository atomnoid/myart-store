// Run with node tests/shop.cjs. No network or real store database.
const assert=require('node:assert/strict')
const fs=require('node:fs'), path=require('node:path'),ts=require('typescript')
const {createHmac}=require('node:crypto')
const {NextRequest}=require('next/server')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'drift-'))
Object.assign(process.env,{STORE_DIR:dir,RAZORPAY_KEY_ID:'rzp_test_mock',RAZORPAY_KEY_SECRET:'mock',RAZORPAY_WEBHOOK_SECRET:'hooks',SITE_ORIGIN:'http://localhost:3000'})
fs.writeFileSync(path.join(dir,'All-3.zip'),'bundle')
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,file)
const {GET,POST}=require('../app/api/shop/route.ts')
const url=process.env.SITE_ORIGIN+'/api/shop'
let amount=4900
global.fetch=async (u,options)=>{
  if(u.endsWith('/orders')){
    assert.equal(JSON.parse(options.body).amount,4900)
    return Response.json({id:'order_1'})
  }
  return Response.json({id:'pay_1',order_id:'order_1',amount,currency:'INR',status:'captured',captured:true})
}
const sig=(s,k='mock')=>createHmac('sha256',k).update(s).digest('hex')
async function run(){
  const cookie=GET(new NextRequest(url)).headers.get('set-cookie').split(';')[0]
  const get=(suffix='')=>GET(new NextRequest(url+suffix,{headers:{cookie}}))
  const post=body=>POST(new NextRequest(url,{method:'POST',headers:{cookie,origin:process.env.SITE_ORIGIN},body:JSON.stringify({id:'all',...body})}))
  const hook=body=>POST(new NextRequest(url+'?webhook',{method:'POST',headers:{'x-razorpay-signature':sig(JSON.stringify(body),'hooks')},body:JSON.stringify(body)}))
  assert.equal(get('?file=all').status,403)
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
  assert.equal(await get('?file=all').text(),'bundle')
  assert.equal(GET(new NextRequest(url+'?file=all')).status,403)
  await post({action:'rate',stars:4})
  await post({action:'rate',stars:5})
  const [all,night]=await get().json()
  assert.equal(all.buyers,1)
  assert.equal(all.stars,5)
  assert.equal(night.owned,true)
  await hook({event:'refund.processed',payload:{refund:{entity:{payment_id:'pay_1'}}}})
  await hook(event)
  assert.equal(get('?file=all').status,403)
  console.log('Shop checks passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
