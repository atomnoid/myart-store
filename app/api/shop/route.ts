import {NextRequest,NextResponse} from 'next/server'
import {randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {configured,db,download} from '../../../lib/cloud'
import {openBundle} from '../../../lib/archive'
import {type Stats,products,catalog,contents,included,trios} from '../../../lib/products'
import {paypalReady,createPaypal,settlePaypal,paypalHook} from '../../../lib/paypal'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const origin=process.env.SITE_ORIGIN?.trim().replace(/\/$/,'') || 'http://localhost:3000'
const secure=origin.startsWith('https://')
const cookie=secure?'__Host-drift':'drift'
const key=process.env.RAZORPAY_KEY_ID || ''
const secret=process.env.RAZORPAY_KEY_SECRET || ''
const webhook=process.env.RAZORPAY_WEBHOOK_SECRET || ''
const headers={'Cache-Control':'private, no-store'}
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers})
const error=(message:string,status=400)=>json({error:message},status)
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
function ownerOf(req:NextRequest){
  const token=req.cookies.get(cookie)?.value
  return token && /^[a-f0-9]{64}$/.test(token)?hash(token):''
}
function owns(records:Stats[],id:string){
  return records.some(record=>record.owned===true && included(record.id,id))
}
export async function GET(req:NextRequest){
  const owner=ownerOf(req)
  const id=req.nextUrl.searchParams.get('file')
  try{
    if(id!==null){
      const p=catalog.find(x=>x.id===id)
      if(!p || !owner || !owns(await db('stats',{owner}),id))return error('Purchase required',403)
      const items=contents(id)
      if(items.length>1){
        const {body,size}=await openBundle(items.map(x=>x.file))
        return new Response(body,{headers:{
          ...headers,'Content-Type':'application/zip','Content-Length':String(size),
          'Content-Disposition':'attachment; filename="'+p.file+'.zip"'
        }})
      }
      return new Response(null,{status:303,headers:{...headers,Location:await download(p.file)}})
    }
    const records:Stats[]=configured?await db('stats',{owner}):[]
    const purchased=trios.filter(t=>owns(records,t.id))
    const res=json([...products,...purchased].map(({id})=>{
      const record=records.find(s=>s.id===id)
      const picked=records.filter(r=>r.id.startsWith('pick-') && r.id!==id && included(r.id,id))
      const buyers=picked.reduce((n,r)=>n+r.buyers,record?.buyers??0)
      return {id,buyers,stars:record?.stars??null,mine:record?.mine??null,direct:!!record?.owned,
        owned:owns(records,id),paypal:configured&&paypalReady,
        international:!!req.headers.get('cf-ipcountry') && req.headers.get('cf-ipcountry')!=='IN'}
    }))
    if(!owner)res.cookies.set(cookie,randomBytes(32).toString('hex'),{secure,httpOnly:true,sameSite:'lax',path:'/',maxAge:34560000})
    return res
  }catch{return error('Store unavailable',503)}
}
function signed(body:string,sig:unknown,k:string){
  return !!k && typeof sig==='string' && /^[a-f0-9]{64}$/.test(sig) &&
    timingSafeEqual(createHmac('sha256',k).update(body).digest(),Buffer.from(sig,'hex'))
}
async function razor(path:string,body?:object){
  const res=await fetch('https://api.razorpay.com/v1/'+path,{
    method:body?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined
  })
  if(!res.ok) throw Error('Provider unavailable')
  return res.json()
}
async function reconcile(payment:string,order:string,owner?:string,item?:string,signature?:string){
  if(!/^pay_[a-zA-Z0-9]+$/.test(payment))return error('Invalid payment')
  const row=await db('lookup',{id:order})
  if(!row)return owner?error('Unknown order',403):json({ignored:true})
  if(owner && (row.owner!==owner || row.item!==item || !signed(row.id+'|'+payment,signature,secret)))
    return error('Invalid checkout',403)
  const p=await razor('payments/'+payment)
  if(p.id!==payment || p.order_id!==row.id || p.currency!=='INR' || p.amount!==row.amount)
    return error('Payment mismatch',403)
  const refunded=p.status==='refunded'||p.amount_refunded>0
  if(!refunded && (p.status!=='captured'||!p.captured))return error('Awaiting payment capture. Check your downloads shortly.',409)
  const changed=await db('settle',{state:refunded?'refunded':'paid',payment,id:order})
  if(owner && (!changed||refunded))return error('This purchase is unavailable.',409)
  return json({ok:true})
}
export async function POST(req:NextRequest){
  try{
    const paypalEvent=req.nextUrl.searchParams.get('webhook')==='paypal'
    const hook=req.nextUrl.searchParams.has('webhook')
    if(!hook && req.headers.get('origin')!==origin)return error('Invalid origin',403)
    if(!hook && !req.headers.get('content-type')?.startsWith('application/json'))return error('JSON required',415)
    if(Number(req.headers.get('content-length'))>65536)return error('Too large',413)
    const raw=await req.text()
    if(Buffer.byteLength(raw)>65536)return error('Too large',413)
    if(paypalEvent){
      try{return await paypalHook(req.headers,raw)?json({ok:true}):error('Invalid webhook',403)}
      catch{return error('Webhook unavailable',503)}
    }
    if(hook && !signed(raw,req.headers.get('x-razorpay-signature'),webhook))return error('Invalid signature',403)
    const body=JSON.parse(raw)
    if(hook){
      if(body.event==='refund.processed'){
        const payment=body.payload.refund.entity.payment_id
        await db('refund',{payment})
        return json({ok:true})
      }
      if(!['payment.captured','order.paid'].includes(body.event))return json({ignored:true})
      const payment=body.payload.payment.entity
      return await reconcile(payment.id,payment.order_id)
    }
    const owner=ownerOf(req)
    if(!owner)return error('Enable cookies and refresh the page.',403)
    if(body.action==='paypal-return'){
      if(!configured||!paypalReady)return error('PayPal unavailable',503)
      try{
        const item=await settlePaypal(body.token,owner)
        return item?json({item}):error('Payment has not been confirmed. Check downloads before paying again.',409)
      }catch{return error('PayPal confirmation pending. Check your downloads shortly.',503)}
    }
    const p=catalog.find(x=>x.id===body.id)
    if(!p)return error('Unknown product')
    if(body.action==='rate'){
      if(!Number.isInteger(body.stars)||body.stars<1||body.stars>5)return error('Invalid rating')
      if(!await db('rate',{owner,item:p.id,stars:body.stars}))return error('Purchase required',403)
      return json({ok:true})
    }
    const paypal=body.action==='paypal-order'
    if(!configured||(paypal?!paypalReady:(!key||!secret||!webhook||(!secure && key.startsWith('rzp_live_')))))return error('Checkout is not configured yet.',503)
    if(body.action==='verify'){
      const {razorpay_order_id:o,razorpay_payment_id:pay,razorpay_signature:s}=body
      if(typeof o!=='string'||typeof pay!=='string'||!signed(o+'|'+pay,s,secret))return error('Invalid signature',403)
      return await reconcile(pay,o,owner,p.id,s)
    }
    if(!paypal && body.action!=='order')return error('Order unavailable')
    const records:Stats[]=await db('stats',{owner})
    if(owns(records,p.id))return error('Order unavailable')
    const items=contents(p.id)
    if('items' in p && items.some(item=>owns(records,item.id)))
      return error('You already own one of these designs. Choose another.')
    if(!await db('limit',{owner}))return error('Try again in a minute.',429)
    await Promise.all(items.map(x=>download(x.file)))
    if(paypal){
      try{return json(await createPaypal(p,owner))}
      catch(e){
        const code=e instanceof Error && /^PP_[A-Z_0-9]+$/.test(e.message)?e.message:'PP_CONNECTION'
        return json({error:'PayPal checkout unavailable. Please try again later.',code},503)
      }
    }
    const amount=p.price*100
    const order=await razor('orders',{amount,currency:'INR',receipt:randomBytes(16).toString('hex')})
    if(order.amount!==amount || order.currency!=='INR' || !/^order_[a-zA-Z0-9]+$/.test(order.id))
      return error('Invalid checkout order',502)
    await db('order',{id:order.id,owner,item:p.id,amount})
    return json({key,order_id:order.id,amount})
  }catch{return error('Checkout unavailable. Check purchases before retrying.',503)}
}
