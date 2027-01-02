// Run after replacing product images. Commit the generated assets and manifest.
import sharp from 'sharp'
import {mkdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

await mkdir('public/previews',{recursive:true})
const manifest={}
for(const [name,file,widths] of [
  ['volume','vol-01.png',[480,768,1080,1440]],
  ['night','0.jpg',[240,384,576,768]],
  ['snow','1.jpg',[240,384,576,768]],
  ['bloom','2.jpg',[240,384,576,768]],
  ['moonbloom','moonbloom.jpeg',[240,384,576,768]],
  ['fireworks','fireworks.jpeg',[240,384,576,768]],
  ['newyear','new-year.jpeg',[240,384,576,768]],
  ['avatar','profile.jpeg',[192]]
]){
  const source=sharp('public/'+file)
  const {width,height}=await source.metadata()
  const entry={width,height,avif:'',fallback:''}
  const candidates=[]
  for(const w of widths){
    const image=source.clone().resize({width:w})
    if(name!=='avatar'){
      const bytes=await image.clone().avif({quality:56,effort:5}).toBuffer()
      candidates.push((await save(bytes,'avif'))+' '+w+'w')
    }
    if(w===widths[1]||name==='avatar'){
      entry.fallback=await save(await image.webp({quality:84}).toBuffer(),'webp')
    }
    async function save(bytes,ext){
      const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12)
      const path='/previews/'+name+'-'+w+'-'+hash+'.'+ext
      await writeFile('public'+path,bytes)
      return path
    }
  }
  entry.avif=candidates.join(', ')
  manifest['/'+file]=entry
}
await writeFile('lib/previews.json',JSON.stringify(manifest,null,2)+'\n')
