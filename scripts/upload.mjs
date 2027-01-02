import {readFile,writeFile} from 'node:fs/promises'
import {crc32} from 'node:zlib'
import {createHash} from 'node:crypto'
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
const only=process.argv[2]
const buckets=await storage('bucket')
if(!only&&!buckets.some(b=>b.id===bucket))await storage('bucket',JSON.stringify({id:bucket,name:bucket,public:false}))
if((await storage('bucket/'+bucket)).public!==false)throw Error('Bucket must be private')
const existing=await storage('object/list/'+bucket,JSON.stringify({prefix:'',limit:100}))
const manifest={}
for(const file of ['ASCII-Bloom.zip','Night-Wings.zip','December-Snow.zip','new year source code.zip','Fireworks.zip','Moonbloom.zip','Creative-Coding-Vol-01.zip']){
  const data=await readFile(new URL('../private/'+file,import.meta.url))
  if(!only||only===file)await upload(file,data)
  else if(!existing.some(o=>o.name===file&&o.metadata?.size===data.length))throw Error('Missing or different remote file: '+file)
  manifest[file]={size:data.length,crc:crc32(data),sha256:createHash('sha256').update(data).digest('hex')}
}
if(only&&!Object.hasOwn(manifest,only))throw Error('Unknown archive')
// Precompute ZIP metadata so the Worker can stream any selection without buffering or recompressing it.
await writeFile(new URL('../lib/archives.json',import.meta.url),JSON.stringify(manifest,null,2)+'\n')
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
