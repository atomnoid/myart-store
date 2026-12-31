import {readFile} from 'node:fs/promises'
const base=process.env.SUPABASE_URL?.replace(/\/$/,'')
const key=process.env.SUPABASE_SECRET_KEY
if(!base?.startsWith('https://')||!key)throw Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local')
async function storage(path,body){
  const response=await fetch(base+'/storage/v1/'+path,{
    method:body?'POST':'GET',headers:{apikey:key,'Content-Type':Buffer.isBuffer(body)?'application/zip':'application/json'},body
  })
  if(!response.ok)throw Error(path+' '+response.status+' '+await response.text())
  return response.json()
}
const bucket='drift-files'
const buckets=await storage('bucket')
if(!buckets.some(b=>b.id===bucket))await storage('bucket',JSON.stringify({id:bucket,name:bucket,public:false}))
if((await storage('bucket/'+bucket)).public!==false)throw Error('Bucket must be private')
const existing=await storage('object/list/'+bucket,JSON.stringify({prefix:'',limit:100}))
for(const file of ['ASCII-Bloom.zip','Night-Wings.zip','December-Snow.zip','new year source code.zip','Fireworks.zip','All-5.zip','Creative-Coding-Vol-01.zip']){
  const data=await readFile(new URL('../private/'+file,import.meta.url))
  if(file==='All-5.zip'){
    const mid=Math.ceil(data.length/2)
    await upload('All-5.part1',data.subarray(0,mid))
    await upload('All-5.part2',data.subarray(mid))
  }else await upload(file,data)
}
async function upload(file,data){
  const prior=existing.find(o=>o.name===file)
  if(prior){
    if(prior.metadata?.size!==data.length)throw Error('Different existing file: '+file)
    console.log('Already present:',file)
    return
  }
  await storage('object/'+bucket+'/'+file,data)
  console.log('Uploaded:',file)
}
