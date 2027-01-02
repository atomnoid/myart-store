// Run after next build. Serve the compiled UI with simulated browser purchases.
// No payments, production API calls or customer sessions are used.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const engines=require('playwright-core')
const names=['moonbloom','fireworks','newyear','night','bloom','snow']
const origin='https://store.test'

async function test(engine){
  const options=engine==='chromium'&&process.env.TEST_BROWSER?{executablePath:process.env.TEST_BROWSER}:{}
  const browser=await engines[engine].launch(options)
  try{
    const page=await browser.newPage({viewport:{width:360,height:760},reducedMotion:'reduce'})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    let owned=[],unavailable=false,order
    await page.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.origin!==origin)return route.abort()
      if(url.pathname==='/api/shop'){
        if(req.method()==='POST'){
          order=req.postDataJSON()
          return route.fulfill({status:503,json:{error:'Simulated checkout'}})
        }
        if(unavailable)return route.fulfill({status:503,json:{error:'Offline'}})
        const ids=['all',...names,'vol01',...owned.filter(id=>id.startsWith('pick-'))]
        return route.fulfill({json:ids.map(id=>({id,owned:owned.includes(id),buyers:0,stars:null,mine:null,paypal:true,international:false}))})
      }
      const p=url.pathname
      const asset=p==='/'?'.next/server/app/index.html':p.startsWith('/_next/static/')?
        path.join('.next',p.slice(7)):path.join('public',p)
      if(!fs.existsSync(asset)||!fs.statSync(asset).isFile())return route.abort()
      return route.fulfill({path:asset})
    })
    const offer=page.locator('.pick-offer')
    const checkout=page.locator('.ribbon .cta')
    async function checkOffer(currency,buttons){
      await offer.waitFor({state:'visible'})
      assert.ok((await page.locator('#pick-title').textContent()).includes(currency))
      assert.equal(await page.locator('.pick').count(),buttons)
      assert.ok(await offer.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    }
    await page.goto(origin)
    await page.locator('.answers button').first().click()
    await checkOffer('₹49',6)
    for(const name of names.slice(0,3))await page.locator('.'+name+' .pick').click()
    assert.ok(await page.locator('.night .pick').isDisabled())
    assert.ok((await checkout.textContent()).includes('₹49'))
    await page.reload()
    await page.locator('.ribbon .cta:enabled').waitFor()
    await checkout.click()
    await page.locator('.notice').click()
    assert.deepEqual(order,{action:'order',id:'pick-fireworks-moonbloom-newyear'})

    // Restore a page after the same browser has bought a trio.
    owned=[...names.slice(0,3),order.id]
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
    await page.locator('.my-trio').waitFor()
    await checkOffer('₹49',3)
    assert.equal(await checkout.count(),0)
    await page.locator('.region').click()
    await page.locator('.answers button').last().click()
    await checkOffer('$3.49',3)

    for(const count of [4,5,6]){
      owned=names.slice(0,count)
      if(count===6)owned.push('all')
      await page.setViewportSize({width:count===6?1024:320,height:760})
      await page.reload()
      await page.locator('.night .cta').filter({hasText:'Downloads'}).waitFor()
      await checkOffer('$3.49',0)
      assert.ok((await offer.innerText()).includes(count+'/6 owned'))
      assert.equal(await checkout.count(),0)
    }
    await page.locator('.region').click()
    await page.locator('.answers button').first().click()
    await checkOffer('₹49',0)
    await page.locator('.all .cta').click()
    await page.locator('dialog[open] .cta').filter({hasText:'Download all 6'}).waitFor()
    await page.locator('dialog[open] .close').click()

    // The banner must also survive a temporary API failure and blocked storage.
    owned=[]
    unavailable=true
    await page.addInitScript(()=>{
      for(const key of ['localStorage','sessionStorage'])
        Object.defineProperty(window,key,{get(){throw new DOMException('Blocked','SecurityError')}})
    })
    await page.reload()
    await page.locator('.pick-retry').waitFor()
    await checkOffer('₹49',6)
    unavailable=false
    await page.locator('.pick-retry').click()
    await page.locator('.answers button').first().click()
    await page.locator('.moonbloom .pick:enabled').waitFor()
    await checkOffer('₹49',6)
    assert.deepEqual(errors,[])
    console.log(engine,'passed Any 3 visibility, price, eligibility, checkout, restore and retry')
  }finally{await browser.close()}
}
;(async()=>{
  const targets=process.argv.slice(2)
  for(const engine of targets.length?targets:['chromium','firefox','webkit'])await test(engine)
})().catch(error=>{console.error(error);process.exitCode=1})
