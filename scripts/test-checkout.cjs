const {parseEnv}=require('node:util')
const {readFileSync,existsSync}=require('node:fs')
const {randomBytes}=require('node:crypto')
const file='.env.razorpay-test'
const config=existsSync(file)?parseEnv(readFileSync(file,'utf8')):{}
const paypal=process.argv.includes('--paypal')
if(paypal){
  const local=parseEnv(readFileSync('.env.local','utf8'))
  if(!local.PAYPAL_SANDBOX_CLIENT_ID || !local.PAYPAL_SANDBOX_CLIENT_SECRET){
    console.error('Set PAYPAL_SANDBOX_CLIENT_ID and PAYPAL_SANDBOX_CLIENT_SECRET in .env.local')
    process.exit(1)
  }
}
if(!/^rzp_test_[a-zA-Z0-9]+$/.test(config.RAZORPAY_KEY_ID||'')||!config.RAZORPAY_KEY_SECRET){
  if(paypal){
    config.RAZORPAY_KEY_ID=''
    config.RAZORPAY_KEY_SECRET=''
  }else{
  console.error('Add Razorpay Test Mode credentials to '+file+'. Live checkout is disabled here.')
  process.exit(1)
  }
}
Object.assign(process.env,{
  PAYPAL_MODE:paypal?'sandbox':'off',
  PAYPAL_LIVE_CLIENT_ID:'',PAYPAL_LIVE_CLIENT_SECRET:'',PAYPAL_LIVE_WEBHOOK_ID:'',
  RAZORPAY_KEY_ID:config.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET:config.RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET:randomBytes(32).toString('hex'),
  NEXT_PUBLIC_LOCAL_TEST:'1',
  SITE_ORIGIN:'http://127.0.0.1:3001'
})
process.argv=[process.execPath,require.resolve('next/dist/bin/next'),'dev','--webpack','-H','127.0.0.1','-p','3001']
require('next/dist/bin/next')
