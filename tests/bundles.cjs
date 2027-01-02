// Offline release audit. Requires the original private ZIPs, Node 24 and Python 3.
const fs=require('node:fs')
const {spawnSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const ts=require('typescript')
require.extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}
}).outputText,file)
const {trios,singles,contents}=require('../lib/products.ts')
const {prepareBundle}=require('../lib/prepare-bundle.ts')
const {openBundle}=require('../lib/archive.ts')
require('../lib/cloud.ts').download=async file=>file

global.fetch=async path=>{
  const item=singles.find(p=>path===p.file || path==='/api/shop?file='+p.id)
  assert.ok(item,'Unexpected request')
  const data=await fs.openAsBlob('private/'+item.file+'.zip')
  return new Response(data,{headers:{'content-length':String(data.size)}})
}

const verify=String.raw`
import io, pathlib, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as outer:
    if outer.namelist()!=sys.argv[1:]:
        raise ValueError('Unexpected bundle contents')
    for name in outer.namelist():
        original=outer.read(name)
        if original!=pathlib.Path('private',name).read_bytes():
            raise ValueError('Changed archive '+name)
        with zipfile.ZipFile(io.BytesIO(original)) as kit:
            if not any(i.file_size and not i.is_dir() for i in kit.infolist()) or kit.testzip():
                raise ValueError('Empty or corrupt archive '+name)
`

async function run(){
  for(const id of ['all',...trios.map(t=>t.id)]){
    const files=contents(id).map(p=>p.file)
    const saved=await prepareBundle(id,new AbortController().signal,()=>{})
    const data=Buffer.from(await saved.arrayBuffer())
    const direct=await openBundle(files)
    assert.equal(direct.size,data.length)
    const hash=createHash('sha256')
    for await(const part of direct.body)hash.update(part)
    assert.equal(hash.digest('hex'),createHash('sha256').update(data).digest('hex'))
    // Use an independent ZIP reader to test both levels of the archive.
    const result=spawnSync(process.platform==='win32'?'python':'python3',
      ['-c',verify,...files.map(f=>f+'.zip')],{input:data})
    if(result.error)throw result.error
    assert.equal(result.status,0,result.stderr.toString())
    console.log('Verified',id,data.length,'bytes')
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
