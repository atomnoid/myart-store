import {NextRequest,NextResponse} from 'next/server'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto'
import {join} from 'node:path'
import {existsSync,createReadStream} from 'node:fs'
import {Readable} from 'node:stream'
import {products} from '../../../lib/products'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const dir=process.env.STORE_DIR || join(process.cwd(),'private')
const origin=process.env.SITE_ORIGIN || 'http://localhost:3000'
const secure=origin.startsWith('https://')
const cookie=secure?'__Host-drift':'drift'
const key=process.env.RAZORPAY_KEY_ID || ''
const secret=process.env.RAZORPAY_KEY_SECRET || ''
const webhook=process.env.RAZORPAY_WEBHOOK_SECRET || ''
const headers={'Cache-Control':'private, no-store'}
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers})
const error=(message:string,status=400)=>json({error:message},status)
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
let db:DatabaseSync
function database(){
  if(!db){
    db=new DatabaseSync(join(dir,key.startsWith('rzp_live_')?'live.sqlite':'test.sqlite'))
    db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS orders(
        id TEXT PRIMARY KEY, owner TEXT, item TEXT, amount INTEGER, payment TEXT UNIQUE,
        state TEXT DEFAULT 'pending', created INTEGER DEFAULT (unixepoch()));
      CREATE INDEX IF NOT EXISTS lookup ON orders(owner,item,state);
      CREATE TABLE IF NOT EXISTS ratings(owner TEXT,item TEXT,stars INTEGER,PRIMARY KEY(owner,item));
      CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY,n INTEGER,expires INTEGER);`)
  }
  return db
}
function ownerOf(req:NextRequest){
  const token=req.cookies.get(cookie)?.value
  return token && /^[a-f0-9]{64}$/.test(token)?hash(token):''
}
function owns(owner:string,id:string){
  return !!owner && !!database().prepare("SELECT 1 FROM orders WHERE owner=? AND item IN (?, 'all') AND state='paid'").get(owner,id)
}
export function GET(req:NextRequest){
  const owner=ownerOf(req)
  const id=req.nextUrl.searchParams.get('file')
  if(id!==null){
    const p=products.find(x=>x.id===id)
    if(!p || !owns(owner,id)) return error('Purchase required',403)
    const file=join(dir,p.file+'.zip')
    if(!existsSync(file)) return error('File unavailable',503)
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream,{headers:{
      ...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+p.file+'.zip"'
    }})
  }
  const stats=products.map(({id})=>({
    id,owned:owns(owner,id),
    ...database().prepare(`SELECT count(*) buyers,round(avg(r.stars),1) stars,
      max(CASE WHEN buyers.owner=? THEN r.stars END) mine
      FROM (SELECT DISTINCT owner FROM orders WHERE item=? AND state='paid') buyers
      LEFT JOIN ratings r ON r.owner=buyers.owner AND r.item=?`).get(owner,id,id)
  }))
  const res=json(stats)
  if(!owner)res.cookies.set(cookie,randomBytes(32).toString('hex'),{secure,httpOnly:true,sameSite:'lax',path:'/',maxAge:34560000})
  return res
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
async function reconcile(payment:string,order:string,owner?:string){
  if(!/^pay_[a-zA-Z0-9]+$/.test(payment))return error('Invalid payment')
  const row=database().prepare('SELECT * FROM orders WHERE id=?').get(order)
  if(!row)return owner?error('Unknown order',403):json({ignored:true})
  if(owner && row.owner!==owner)return error('Wrong session',403)
  const p=await razor('payments/'+payment)
  if(p.id!==payment || p.order_id!==row.id || p.currency!=='INR' || p.amount!==row.amount)
    return error('Payment mismatch',403)
  const refunded=p.status==='refunded'||p.amount_refunded>0
  if(!refunded && (p.status!=='captured'||!p.captured))return error('Awaiting payment capture. Check your downloads shortly.',409)
  database().prepare(`UPDATE orders SET state=?,payment=? WHERE id=? AND state!='refunded'
    AND (payment IS NULL OR payment=?)`).run(refunded?'refunded':'paid',payment,order,payment)
  return json({ok:true})
}
export async function POST(req:NextRequest){
  try{
    const hook=req.nextUrl.searchParams.has('webhook')
    if(!hook && req.headers.get('origin')!==origin)return error('Invalid origin',403)
    if(Number(req.headers.get('content-length'))>65536)return error('Too large',413)
    const raw=await req.text()
    if(hook && !signed(raw,req.headers.get('x-razorpay-signature'),webhook))return error('Invalid signature',403)
    const body=JSON.parse(raw)
    if(hook){
      if(body.event==='refund.processed'){
        const payment=body.payload.refund.entity.payment_id
        database().prepare("UPDATE orders SET state='refunded' WHERE payment=?").run(payment)
        return json({ok:true})
      }
      if(!['payment.captured','order.paid'].includes(body.event))return json({ignored:true})
      const payment=body.payload.payment.entity
      return await reconcile(payment.id,payment.order_id)
    }
    const owner=ownerOf(req)
    if(!owner)return error('Enable cookies and refresh the page.',403)
    const p=products.find(x=>x.id===body.id)
    if(!p)return error('Unknown product')
    if(body.action==='rate'){
      if(!database().prepare("SELECT 1 FROM orders WHERE owner=? AND item=? AND state='paid'").get(owner,p.id))return error('Purchase required',403)
      if(!Number.isInteger(body.stars)||body.stars<1||body.stars>5)return error('Invalid rating')
      database().prepare('INSERT OR REPLACE INTO ratings VALUES (?,?,?)').run(owner,p.id,body.stars)
      return json({ok:true})
    }
    if(!key||!secret||!webhook||(!secure && key.startsWith('rzp_live_')))return error('Checkout is not configured yet.',503)
    if(body.action==='verify'){
      const {razorpay_order_id:o,razorpay_payment_id:pay,razorpay_signature:s}=body
      if(!signed(o+'|'+pay,s,secret))return error('Invalid signature',403)
      return await reconcile(pay,o,owner)
    }
    if(body.action!=='order'||owns(owner,p.id))return error('Order unavailable')
    if(!existsSync(join(dir,p.file+'.zip')))return error('File unavailable',503)
    database().exec('DELETE FROM limits WHERE expires<unixepoch()')
    for(const [bucket,max] of [[owner,8],['global',120]] as const){
      const limit=database().prepare('INSERT INTO limits VALUES (?,1,unixepoch()+60) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n').get(bucket)
      if(Number(limit?.n)>max)return error('Try again in a minute.',429)
    }
    const amount=p.price*100
    const order=await razor('orders',{amount,currency:'INR',receipt:randomBytes(16).toString('hex')})
    database().prepare('INSERT INTO orders(id,owner,item,amount) VALUES(?,?,?,?)').run(order.id,owner,p.id,amount)
    return json({key,order_id:order.id,amount})
  }catch{return error('Could not confirm with Razorpay. Refresh to check purchases before retrying.',503)}
}
