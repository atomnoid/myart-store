import manifest from './archives.json'

// One ZIP32 layout shared by the browser and the direct download route.
// Store the original ZIPs unchanged, including their guides, assets and videos.
export function zipLayout(files:string[]){
  if(!files.length || files.length>65535 || new Set(files).size!==files.length)
    throw Error('Invalid selection')
  const records:Uint8Array<ArrayBuffer>[]=[]
  let offset=0
  const entries=files.map(file=>{
    const name=file+'.zip'
    const meta=manifest[name as keyof typeof manifest]
    if(!meta?.size)throw Error('Unknown archive')
    const filename=new TextEncoder().encode(name)
    const header=new Uint8Array(30+filename.length)
    const local=new DataView(header.buffer)
    local.setUint32(0,0x04034b50,true)
    local.setUint16(4,20,true)
    local.setUint16(6,0x800,true) // UTF-8
    local.setUint16(12,33,true) // DOS epoch
    local.setUint32(14,meta.crc,true)
    local.setUint32(18,meta.size,true)
    local.setUint32(22,meta.size,true)
    local.setUint16(26,filename.length,true)
    header.set(filename,30)
    const record=new Uint8Array(46+filename.length)
    const central=new DataView(record.buffer)
    central.setUint32(0,0x02014b50,true)
    central.setUint16(4,20,true)
    record.set(header.subarray(4,30),6)
    central.setUint32(42,offset,true)
    record.set(filename,46)
    records.push(record)
    offset+=header.length+meta.size
    return {file,header,...meta}
  })
  const length=records.reduce((n,r)=>n+r.length,0)
  const size=offset+length+22
  if(size>=0xffffffff)throw Error('ZIP32 size limit exceeded')
  const end=new Uint8Array(22)
  const footer=new DataView(end.buffer)
  footer.setUint32(0,0x06054b50,true)
  footer.setUint16(8,entries.length,true)
  footer.setUint16(10,entries.length,true)
  footer.setUint32(12,length,true)
  footer.setUint32(16,offset,true)
  return {entries,trailer:[...records,end],size}
}
