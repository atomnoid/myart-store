import {randomUUID} from 'node:crypto'
import {db} from './cloud'
import {products} from './products'

const live=process.env.PAYPAL_MODE==='live'
const sandbox=process.env.PAYPAL_MODE==='sandbox'
const origin=process.env.SITE_ORIGIN?.trim().replace(/\/$/,'')||''
const client=live?process.env.PAYPAL_LIVE_CLIENT_ID:process.env.PAYPAL_SANDBOX_CLIENT_ID
const secret=live?process.env.PAYPAL_LIVE_CLIENT_SECRET:process.env.PAYPAL_SANDBOX_CLIENT_SECRET
const webhook=live?process.env.PAYPAL_LIVE_WEBHOOK_ID:process.env.PAYPAL_SANDBOX_WEBHOOK_ID
const api=live?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com'
const host=live?'https://www.paypal.com':'https://www.sandbox.paypal.com'
const loopback=/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
// Keep both providers in the same database mode. Never expose sandbox checkout on production.
export const paypalReady=!!(client && secret && (
  (live && webhook && origin.startsWith('https://') && process.env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')) ||
  (sandbox && loopback && process.env.NODE_ENV!=='production' && !process.env.RAZORPAY_KEY_ID?.startsWith('rzp_live_'))
))
const valid=(id:unknown):id is string=>typeof id==='string' && /^[A-Z0-9]{10,32}$/.test(id)
const orderKey=(id:string)=>'pp:'+id

async function connect(){
  if(!paypalReady)throw Error('PayPal disabled')
  // Workers supports manual redirect handling. Never forward credentials to a redirect.
  const opts={cache:'no-store' as const,redirect:'manual' as const}
  const common={Accept:'application/json','User-Agent':'ClouddriftStore/1.0'}
  const token=await fetch(api+'/v1/oauth2/token',{...opts,method:'POST',signal:AbortSignal.timeout(9000),
    headers:{...common,Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},
    body:'grant_type=client_credentials'})
  if(!token.ok)throw Error('PP_AUTH_'+token.status)
  const {access_token}=await token.json()
  if(!access_token)throw Error('Missing token')
  return async function call(path:string,body?:object,requestId?:string){
    const response=await fetch(api+path,{...opts,method:body?'POST':'GET',signal:AbortSignal.timeout(12000),
      headers:{...common,Authorization:'Bearer '+access_token,'Content-Type':'application/json',
        ...(requestId?{'PayPal-Request-Id':requestId}:{})},
      body:body?JSON.stringify(body):undefined})
    if(!response.ok)throw Error('PP_API_'+response.status)
    return response.json()
  }
}
type Call=Awaited<ReturnType<typeof connect>>
export async function createPaypal(p:typeof products[number],owner:string){
  const call=await connect()
  const order=await call('/v2/checkout/orders',{
    intent:'CAPTURE',
    purchase_units:[{reference_id:p.id,description:p.name,amount:{currency_code:'USD',value:(p.usdCents/100).toFixed(2)}}],
    payment_source:{paypal:{experience_context:{shipping_preference:'NO_SHIPPING',user_action:'PAY_NOW',
      return_url:origin+'/?paypal=return',cancel_url:origin+'/?paypal=cancel'}}}
  },randomUUID())
  const link=order.links?.find((l:{rel:string})=>['payer-action','approve'].includes(l.rel))
  if(!valid(order.id)||!link?.href||new URL(link.href).origin!==host)throw Error('PP_RESPONSE')
  try{await db('order',{id:orderKey(order.id),item:p.id,amount:p.usdCents,owner})}
  catch{throw Error('PP_STORAGE')}
  return {redirect:link.href}
}

export async function settlePaypal(id:string,owner?:string,connection?:Call){
  if(!valid(id))return null
  const row=await db('lookup',{id:orderKey(id)})
  if(!row|| (owner!==undefined && row.owner!==owner)||row.state==='refunded')return null
  const p=products.find(product=>product.id===row.item)
  if(!p || row.amount!==p.usdCents)return null
  const call=connection||await connect()
  const path='/v2/checkout/orders/'+id
  let order=await call(path)
  const matches=(a:{currency_code:string,value:string})=>a?.currency_code==='USD' && a.value===(row.amount/100).toFixed(2)
  function check(){
    const unit=order.purchase_units?.[0]
    return order.id===id && order.intent==='CAPTURE' && order.purchase_units?.length===1 &&
      unit.reference_id===row.item && matches(unit.amount)
  }
  if(!check())return null
  if(order.status==='APPROVED'){
    // The return page and APPROVED webhook may arrive at the same time.
    try{await call(path+'/capture',{},'capture-'+id)}
    catch{ /* Read authoritative state before retrying a potentially completed charge. */ }
    order=await call(path)
    if(!check()||order.status==='APPROVED')throw Error('Capture not confirmed')
  }
  const captures=order.purchase_units[0].payments?.captures
  const capture=captures?.[0]
  if(order.status!=='COMPLETED'||captures?.length!==1||!valid(capture?.id)||!matches(capture.amount))return null
  const refunded=['REFUNDED','PARTIALLY_REFUNDED'].includes(capture.status)
  if(!refunded && capture.status!=='COMPLETED')return null
  const changed=await db('settle',{id:row.id,payment:orderKey(capture.id),state:refunded?'refunded':'paid'})
  return changed&&!refunded?p.id:null
}

export async function paypalHook(headers:Headers,raw:string){
  if(!paypalReady||!webhook)return false
  const transmission_id=headers.get('paypal-transmission-id')
  const transmission_time=headers.get('paypal-transmission-time')
  const transmission_sig=headers.get('paypal-transmission-sig')
  const auth_algo=headers.get('paypal-auth-algo')
  const cert_url=headers.get('paypal-cert-url')
  if(!transmission_id||!transmission_time||!transmission_sig||!auth_algo||!cert_url)return false
  const event=JSON.parse(raw)
  const call=await connect()
  const proof=await call('/v1/notifications/verify-webhook-signature',{
    transmission_id,transmission_time,transmission_sig,auth_algo,cert_url,webhook_id:webhook,webhook_event:event
  })
  if(proof.verification_status!=='SUCCESS')return false
  const resource=event.resource
  switch(event.event_type){
    case 'CHECKOUT.ORDER.APPROVED':
      await settlePaypal(resource.id,undefined,call)
      break
    case 'PAYMENT.CAPTURE.COMPLETED':{
      const id=resource.supplementary_data?.related_ids?.order_id
      if(!valid(id))throw Error('No related order')
      await settlePaypal(id,undefined,call)
      break
    }
    case 'PAYMENT.CAPTURE.REFUNDED':
    case 'PAYMENT.CAPTURE.REVERSED':{
      const up=resource.links?.find((l:{rel:string})=>l.rel==='up')?.href
      const id=resource.supplementary_data?.related_ids?.capture_id ||
        up?.match(/\/payments\/captures\/([A-Z0-9]+)(?:\?|$)/)?.[1] ||
        (event.event_type==='PAYMENT.CAPTURE.REVERSED'?resource.id:null)
      if(!valid(id))throw Error('No related capture')
      await db('refund',{payment:orderKey(id)})
    }
  }
  return true
}
