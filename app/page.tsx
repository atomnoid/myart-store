'use client'
import {Fragment,useState,useEffect,useRef} from 'react'
import {catalog,originals,volume,singles,contents,trios,trioId,anyThree,availableForTrio,type Stats} from '../lib/products'
import previews from '../lib/previews.json'
import {BundleDownload} from './bundle-download'

const bannerSizes='(max-width:560px) calc(100vw - 30px), (max-width:742px) calc(100vw - 50px), 692px'
const cardSizes='(max-width:560px) calc(50vw - 24px), (max-width:742px) calc(50vw - 45px), 326px'
function Preview({src,alt,active}:{src:string,alt:string,active?:boolean}){
  const image=previews[src as keyof typeof previews]
  const hero=src===volume.image
  return <picture>
    <source type="image/avif" srcSet={image.avif} sizes={hero?bannerSizes:cardSizes}/>
    <img src={image.fallback} width={image.width} height={image.height} alt={alt}
      fetchPriority={hero||src==='/0.jpg'?'high':'auto'} decoding="async"
      aria-hidden={active===false} className={active?'shown':undefined}/>
  </picture>
}

declare global {
  interface Window {Razorpay?:new(options:Record<string,unknown>)=>{open():void}}
}
const slides=singles
const api='/api/shop'
const liveStore='https://store.clouddrift-codes.workers.dev'
// Seller-reported minimum sales on other platforms. Never grant access from these figures.
const previousSales:Record<string,number>={all:20,night:20,bloom:20,snow:30,vol01:16,newyear:11,fireworks:7}
const usd=(cents:number)=>'$'+(cents/100).toFixed(2)
const localTest=process.env.NEXT_PUBLIC_LOCAL_TEST==='1'
function Globe(){
  return <svg viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9.6"/><ellipse cx="12" cy="12" rx="4.4" ry="9.6"/><path d="M2 12h20"/></svg>
}
function Arrow(){
  return <svg viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>
}
function Price({item,dollars}:{item:typeof catalog[number],dollars:boolean}){
  const combo=item.id==='all'
  const pack=item.id===volume.id
  const now=dollars?item.usdCents:item.price
  const list=combo?singles.reduce((sum,p)=>sum+(dollars?p.usdCents:p.price),0)
    :pack?(dollars?999:volume.mrp):(dollars?199:39)
  const money=(n:number)=>dollars?usd(n):'₹'+n
  return <div className="price">
    <strong>{money(now)}</strong>
    <del aria-label={(combo?'Purchased separately ':'List price ')+money(list)}>{money(list)}</del>
    <b>Save {money(list-now)}</b>
  </div>
}
async function request(body?:object){
  const res=await fetch(api,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
  const data=await res.json()
  if(!res.ok)throw Error(data.error)
  return data
}
function checkoutScript(){
  if(window.Razorpay)return Promise.resolve()
  return new Promise<void>((resolve,reject)=>{
    const s=document.createElement('script')
    s.src='https://checkout.razorpay.com/v1/checkout.js'
    s.onload=()=>resolve()
    s.onerror=()=>reject(Error('Could not load Razorpay. Check your connection.'))
    document.head.append(s)
  })
}
function Carousel(){
  const [index,set]=useState(0)
  const [paused,pause]=useState(true)
  useEffect(()=>{pause(matchMedia('(prefers-reduced-motion: reduce)').matches)},[])
  useEffect(()=>{
    if(paused)return
    const timer=setInterval(()=>{if(!document.hidden)set(i=>(i+1)%slides.length)},3600)
    return ()=>clearInterval(timer)
  },[paused])
  const start=useRef(0)
  function slide(i:number){
    pause(true)
    const next=(i+slides.length)%slides.length
    set(next)
    try{localStorage.setItem('drift.slide',String(next))}catch{}
  }
  useEffect(()=>{try{set(Math.abs(Number(localStorage.getItem('drift.slide'))%slides.length)||0)}catch{}},[])
  return <div className="carousel" onTouchStart={e=>start.current=e.touches[0].clientX}
    onTouchEnd={e=>{const dx=e.changedTouches[0].clientX-start.current;if(Math.abs(dx)>35)slide(index-Math.sign(dx))}}>
    {slides.map((s,i)=><Preview key={s.id} src={s.image} alt={s.name} active={i===index}/>)}
    <button aria-label="Previous design" onClick={()=>slide(index-1)}>‹</button>
    <button aria-label="Next design" onClick={()=>slide(index+1)}>›</button>
    <button className="play" aria-label={paused?'Play slideshow':'Pause slideshow'} onClick={()=>pause(!paused)}>{paused?'▶':'Ⅱ'}</button>
    <div className="dots">{slides.map((s,i)=><i key={s.id} className={index===i?'active':''}/>)}</div>
  </div>
}
export default function Store(){
  const [stats,setStats]=useState<Stats[]>([])
  const [loadFailed,setLoadFailed]=useState(false)
  const refreshVersion=useRef(0)
  const [busy,setBusy]=useState('')
  const [message,notify]=useState('')
  const [selected,select]=useState('')
  const modal=useRef<HTMLDialogElement>(null)
  const confirmBuy=useRef<HTMLDialogElement>(null)
  const product=catalog.find(p=>p.id===selected)
  const purchase=stats.find(s=>s.id===selected)
  const [picks,setPicks]=useState<string[]>([])
  const chosen=picks.map(id=>singles.find(p=>p.id===id)!)
  const trio=trios.find(t=>t.id===trioId(picks))
  const myTrios=trios.filter(t=>stats.some(s=>s.id===t.id&&s.owned))
  const available=availableForTrio(stats)
  const canPick=available.length>=3
  const rating=stats.find(s=>s.id===selected)?.mine
  const pack=stats.find(s=>s.id===volume.id)
  const [currency,setCurrency]=useState<'INR'|'USD'|null>(null)
  const [ask,setAsk]=useState(false)
  const country=useRef<HTMLButtonElement>(null)
  function dismiss(){
    setAsk(false)
    try{sessionStorage.setItem('drift.dismissed','1')}catch{}
  }
  const dollars=!!pack?.paypal && (process.env.NEXT_PUBLIC_LOCAL_TEST==='1'||(currency?currency==='USD':!!pack.international))
  const price=(p:typeof anyThree)=>dollars?usd(p.usdCents):'₹'+p.price
  const savings=price({price:singles[0].price*3-anyThree.price,usdCents:singles[0].usdCents*3-anyThree.usdCents})
  function togglePick(id:string){
    if(busy)return
    dismiss()
    setPicks(current=>current.includes(id)?current.filter(x=>x!==id):current.length<3?[...current,id]:current)
  }
  function choose(value:'INR'|'USD'){
    dismiss()
    setCurrency(value)
    try{localStorage.setItem('drift.currency',value)}catch{}
  }
  async function refresh(){
    const version=++refreshVersion.current
    try{
      const next:Stats[]=await request()
      if(version!==refreshVersion.current)return
      if(!Array.isArray(next)||!singles.every(p=>next.some(s=>s.id===p.id)))throw Error('Incomplete catalog')
      setLoadFailed(false)
      setStats(next)
      const eligible=availableForTrio(next)
      setPicks(ids=>eligible.length<3?[]:ids.filter(id=>eligible.some(p=>p.id===id)))
    }catch{
      if(version===refreshVersion.current)setLoadFailed(true)
    }
  }
  useEffect(()=>{
    try{
      const saved=localStorage.getItem('drift.currency')
      if(saved==='USD'||saved==='INR')setCurrency(saved)
      const stored=JSON.parse(sessionStorage.getItem('drift.picks')||'[]')
      if(Array.isArray(stored))setPicks([...new Set<string>(stored.filter(id=>singles.some(p=>p.id===id)))].slice(0,3))
    }catch{}
    const params=new URLSearchParams(location.search)
    if(!localTest&&!params.has('paypal')&&!location.hash){
      try{setAsk(!localStorage.getItem('drift.currency')&&!sessionStorage.getItem('drift.dismissed'))}catch{setAsk(true)}
    }
    if(params.has('paypal')){
      history.replaceState(null,'',location.pathname)
      if(params.get('paypal')==='return' && params.get('token')){
        setBusy('confirm')
        choose('USD')
        request({action:'paypal-return',token:params.get('token')})
          .then(async data=>{await refresh();show(data.item)})
          .catch(e=>notify(e.message))
          .finally(()=>setBusy(''))
      }else notify('PayPal checkout cancelled.')
    }
    const target=catalog.find(p=>location.hash==='#buy-'+p.id)
    if(target && location.origin===liveStore){
      const requested=params.get('currency')
      if(requested==='INR'||requested==='USD')choose(requested)
      history.replaceState(null,'',location.pathname)
      select(target.id)
      confirmBuy.current?.showModal()
    }
    refresh()
    function restore(event:PageTransitionEvent){if(event.persisted)refresh()}
    window.addEventListener('pageshow',restore)
    window.addEventListener('focus',refresh)
    const timer=setInterval(()=>{if(!document.hidden)refresh()},30000)
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('pageshow',restore)
    }
  },[])
  useEffect(()=>{
    if(stats.length)try{sessionStorage.setItem('drift.picks',JSON.stringify(picks))}catch{}
  },[picks,stats])
  function show(id:string){dismiss();select(id);modal.current?.showModal()}
  async function buy(p:typeof catalog[number]){
    if(busy)return
    dismiss()
    if(['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&process.env.NEXT_PUBLIC_LOCAL_TEST!=='1'){
      location.assign(liveStore+'/?currency='+(dollars?'USD':'INR')+'#buy-'+p.id)
      return
    }
    notify('')
    setBusy(p.id)
    try{
      if(dollars){
        const order=await request({action:'paypal-order',id:p.id})
        location.assign(order.redirect)
        return
      }
      const order=await request({action:'order',id:p.id})
      if(process.env.NEXT_PUBLIC_LOCAL_TEST==='1'&&!order.key?.startsWith('rzp_test_'))throw Error('Live checkout blocked in test mode.')
      await checkoutScript()
      const Razor=window.Razorpay!
      new Razor({...order,name:'Clouddrift.h',description:p.name,currency:'INR',theme:{color:'#6943ed'},
        modal:{ondismiss:()=>{setBusy('');refresh()}},
        handler:async(result:object)=>{
          try{
            await request({...result,id:p.id,action:'verify'})
            await refresh()
            show(p.id)
          }catch(e){notify((e as Error).message)}
          finally{setBusy('')}
        }
      }).open()
    }catch(e){notify((e as Error).message);setBusy('')}
  }
  async function rate(stars:number){
    try{await request({action:'rate',id:selected,stars});await refresh()}
    catch{modal.current?.close();notify('Rating unavailable. Refresh and try again.')}
  }
  return <>
    <link rel="preload" as="image" type="image/avif" imageSrcSet={previews['/vol-01.png'].avif} imageSizes={bannerSizes} fetchPriority="high"/>
    <header>
      {process.env.NEXT_PUBLIC_LOCAL_TEST==='1'&&<p><strong>Test Mode · No real payments</strong></p>}
      <div className="avatar"><img src={previews['/profile.jpeg'].fallback} width="78" height="78" alt=""/><span>✦</span></div>
      <h1>Clouddrift<span>.h</span></h1>
      <nav>
        <a href="https://www.instagram.com/clouddrift.h?avpt=MWh0bzZtbTFwMmRqYg==" target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" fill="none" stroke="#e63581" strokeWidth="2.3"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.5" cy="6.6" r=".45"/></svg>Instagram</a>
        <a href="https://youtube.com/@cirrocodes?si=-UDIPDLV8_H7w5WZ" target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24"><rect x="1" y="4" width="22" height="16" rx="5" fill="#f22"/><path fill="white" d="M10 8v8l6-4z"/></svg>YouTube</a>
      </nav>
      <p>I spent hours coding these animations. Grab the source, change a few lines and <strong>make them yours.</strong></p>
      {busy==='confirm'&&<p role="status">Confirming your PayPal payment…</p>}
    </header>
    <main>
      <div className="sale">
        <div className="sale-title"><span aria-hidden="true">✳</span> New Year Sale</div>
        {pack?.paypal&&!localTest&&<button ref={country} className="region" aria-label="Change checkout region" aria-expanded={ask} disabled={!!busy} onClick={()=>setAsk(!ask)}>
          <Globe/>{dollars?'USD $':'INR ₹'}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
        </button>}
      </div>
      {ask&&pack?.paypal&&!localTest&&<aside role="dialog" aria-labelledby="region-title" className="country" onKeyDown={e=>{if(e.key==='Escape'){dismiss();country.current?.focus()}}}>
        <button className="close" aria-label="Dismiss region question" onClick={dismiss}>×</button>
        <div className="country-title"><Globe/><h2 id="region-title">Do you live in India?</h2></div>
        <p>Choose how you’d like to pay. You can switch anytime.</p>
        <div className="answers">
          <button onClick={()=>choose('INR')}>Yes <span>₹ INR · Razorpay</span></button>
          <button onClick={()=>choose('USD')}>No <span>$ USD · PayPal</span></button>
        </div>
      </aside>}
      <article className="volume">
        <Preview src={volume.image} alt="3D moving patterns and ASCII animations in Three.js and Python"/>
        <div className="pack-info">
          <div className="pack-copy">
            <strong>VOL. 01</strong> <b>Three.js + Python</b>
            <h2>{volume.name}</h2>
            <div className="meta">{pack?.stars&&<>★ {pack.stars.toFixed(1)} · </>}{previousSales.vol01+(pack?.buyers??0)}+ bought · Full source code · One ZIP</div>
          </div>
          <div className="pack-price">
            <Price item={volume} dollars={dollars}/>
            <button className="cta" disabled={!pack||!!busy} onClick={()=>pack?.owned?show(volume.id):buy(volume)}>
              {pack?.owned?'Download ZIP ↓':busy===volume.id?'Opening…':<>Buy all 50 <Arrow/></>}
            </button>
          </div>
        </div>
      </article>
      {originals.map((p,i)=>{
      const s=stats.find(x=>x.id===p.id)
      const picked=picks.includes(p.id)
      const singleBuy=i>0&&!s?.owned
      const buyLabel=picks.length?'Buy single':'Buy code'
      const count=(previousSales[p.id]??0)+(s?.buyers??0)
      return <Fragment key={p.id}>
        {i===1&&myTrios.map(t=><button className="my-trio" key={t.id} onClick={()=>show(t.id)}>
          <span>Your 3 designs<strong>{t.items.map(item=>item.name).join(' · ')}</strong></span>
          Downloads ↓
        </button>)}
        {i===1&&<section className="pick-offer" aria-labelledby="pick-title">
          <svg viewBox="0 0 60 54" aria-hidden="true">
            <rect x="7" y="9" width="28" height="38" rx="6" fill="#9bebe0" transform="rotate(-18 21 28)"/>
            <rect x="25" y="9" width="28" height="38" rx="6" fill="#ffcf55" transform="rotate(18 39 28)"/>
            <rect x="15" y="5" width="30" height="41" rx="6" fill="#6039dc" stroke="white" strokeWidth="2"/>
            <path d="M30 13Q31 24 41 25Q31 26 30 37Q29 26 19 25Q29 24 30 13" fill="white"/>
          </svg>
          <div><h2 id="pick-title">Get any 3 at <strong>{price(anyThree)}</strong> only</h2>
          <p>{loadFailed&&!stats.length?'Couldn’t load your designs.':
            canPick?<>Tap <b>+</b> on three designs below</>:
            available.length===0?'You already own all '+singles.length+' designs.':
            'You need 3 unowned designs. Only '+available.length+' left.'}</p></div>
          {loadFailed&&!stats.length?<button className="pick-retry" onClick={refresh}>Retry</button>:
            canPick?<span>Save {savings}</span>:
            <span>{singles.length-available.length}/{singles.length} owned</span>}
        </section>}
      <article className={p.id+(picked?' picked':'')}>
        <div className="art">
          {i?<Preview src={p.image} alt={p.id==='newyear'?'2027 fireworks over a city skyline':p.name}/>:<Carousel/>}
          {i<4 && <b>{i?'New':singles.length+' in 1'}</b>}
          {i>0&&canPick&&!s?.owned&&<button className="pick" aria-pressed={picked}
            aria-label={(picked?'Remove ':'Add ')+p.name+(picked?' from':' to')+' Any 3'}
            disabled={!s||!!busy||(!picked&&picks.length===3)} onClick={()=>togglePick(p.id)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={picked?'M5 12l5 5 9-10':'M5 12h14M12 5v14'}/>
            </svg>
          </button>}
        </div>
        <div className="info">
          <h2>{i?p.name:p.name+' Animations'}</h2>
          <div className="stats">
            <div>{count?count+'+ bought':'Full source code'}</div>
            {(s?.stars!=null||!['newyear','moonbloom'].includes(p.id))&&<div>{s?.stars!=null?'Buyers':'Creator'} <span>★</span> {s?.stars?.toFixed(1)??(p.id==='snow'?'4.8':'5.0')}</div>}
          </div>
          <Price item={p} dollars={dollars}/>
          <button className={singleBuy?'cta buy-code':'cta'} disabled={!s||!!busy}
            aria-label={singleBuy&&busy!==p.id?buyLabel+' · '+price(p)+' for '+p.name:undefined}
            aria-busy={busy===p.id} onClick={()=>s?.owned?show(p.id):buy(p)}>
            {s?.owned?'Downloads ↓':busy===p.id?'Opening…':singleBuy?<>
              <svg aria-hidden="true" viewBox="0 0 20 24" fill="currentColor">
                <path d="M11.4 1.4C12 0.5 13.5 1 13.3 2.1l-1.4 7h5.3c1 0 1.5 1.1.9 1.9L8.4 22.6c-.7.8-2.1.2-1.9-.9l1.6-7H2.8c-1 0-1.5-1.1-.9-1.9z"/>
              </svg>
              {buyLabel}<span>{price(p)}</span>
            </>:<>Buy all {singles.length} <Arrow/></>}
          </button>
          {p.demo?<a className="demo" href={p.demo} target="_blank" rel="noreferrer">▷ Watch demo</a>:<small>{i?'Demo coming soon':singles.length+' ZIPs · One download'}</small>}
        </div>
      </article>
      </Fragment>
    })}</main>
    <footer className={picks.length?'with-ribbon':''}>No signup · Payments via {dollars?'PayPal':'Razorpay'}</footer>
    {picks.length>0&&canPick&&<aside className="ribbon" aria-label="Any 3 checkout">
      <div className="ribbon-top">
        <strong role="status">{picks.length}/3 selected · {trio?'You save '+savings:'Pick '+(3-picks.length)+' more'}</strong>
        <button disabled={!!busy} onClick={()=>setPicks([])}>Clear</button>
      </div>
      <div className="ribbon-row">
        <div className="slots">
          {[0,1,2].map(i=>chosen[i]?
            <button key={chosen[i].id} disabled={!!busy} onClick={()=>togglePick(chosen[i].id)}
              title={chosen[i].name} aria-label={'Remove '+chosen[i].name}>
              <img src={previews[chosen[i].image as keyof typeof previews].fallback} alt={chosen[i].name}/>
              <span aria-hidden="true">×</span>
            </button>:<span key={i} aria-hidden="true">+</span>)}
        </div>
        <button className="cta" disabled={!trio||!stats.length||!!busy} onClick={()=>trio&&buy(trio)}>
          {trio&&busy===trio.id?'Opening…':<>Checkout · {price(anyThree)} <Arrow/></>}
        </button>
      </div>
    </aside>}
    <dialog ref={confirmBuy}>
      <button className="close" aria-label="Close" onClick={()=>confirmBuy.current?.close()}>×</button>
      <h2>{product?.name}</h2>
      <p>You’re on the live store. Your downloads will be available in this browser after payment.</p>
      {product&&<button className="cta" disabled={!stats.length||!!busy} onClick={()=>{
        confirmBuy.current?.close()
        if(stats.find(s=>s.id===product.id)?.owned)show(product.id)
        else buy(product)
      }}>{stats.find(s=>s.id===product.id)?.owned?'Downloads ↓':'Pay '+price(product)+' with '+(dollars?'PayPal':'Razorpay')}</button>}
    </dialog>
    {message&&<button role="alert" className="notice" onClick={()=>notify('')}>{message} ×</button>}
    <dialog ref={modal} className="downloads" onClose={()=>select('')}>
      <button className="close" aria-label="Close" onClick={()=>modal.current?.close()}>×</button>
      <h2>{product?.name}</h2>
      <p>{contents(selected).length>1
        ?'Extract the main ZIP first, then unzip each project. You can download again in this browser.'
        :'Save your file now. You can download again in this browser while your purchase cookie is saved.'}</p>
      {product&&(contents(selected).length>1
        ?<BundleDownload key={selected} id={selected} file={product.file}/>
        :<a className="cta" href={api+'?file='+selected} download>Download {product.name} ↓</a>)}
      {contents(selected).filter(p=>p.id!==selected).map(p=>
        <a key={p.id} className="single" href={api+'?file='+p.id} download>Download {p.name} ↓</a>)}
      {purchase?.direct&&<>
        <h3>{rating?'Your rating':'Rate this purchase'}</h3>
        {[1,2,3,4,5].map(n=><button key={n} className={'star '+(n<=(rating||0)?'lit':'')} onClick={()=>rate(n)} aria-label={n+' stars'}>★</button>)}
      </>}
    </dialog>
  </>
}
