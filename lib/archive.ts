import {download} from './cloud'
import manifest from './archives.json'

// ZIP32, stored entries. The originals are already ZIPs. Only headers, the
// central directory and one chunk need to be in memory on the Worker.
async function* zip(files:string[],signal:AbortSignal){
  const directory:Buffer[]=[]
  let offset=0
  for(const file of files){
    const name=file+'.zip'
    const entry=manifest[name as keyof typeof manifest]
    if(!entry)throw Error('Unknown archive')
    const {size,crc}=entry
    const filename=Buffer.from(name)
    const header=Buffer.alloc(30+filename.length)
    header.writeUInt32LE(0x04034b50,0)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(0x800,6) // UTF-8 filename
    header.writeUInt16LE(33,12) // DOS epoch, Jan 1 1980
    header.writeUInt32LE(crc,14)
    header.writeUInt32LE(size,18)
    header.writeUInt32LE(size,22)
    header.writeUInt16LE(filename.length,26)
    filename.copy(header,30)
    const record=Buffer.alloc(46+filename.length)
    record.writeUInt32LE(0x02014b50,0)
    record.writeUInt16LE(20,4)
    header.copy(record,6,4,30)
    record.writeUInt32LE(offset,42)
    filename.copy(record,46)
    directory.push(record)
    offset+=header.length+size

    // Sign each source just before reading so slow mobile downloads never
    // depend on the validity of URLs issued at the beginning of the stream.
    const response=await fetch(await download(file),{cache:'no-store',redirect:'manual',signal})
    if(response.status!==200||!response.body)throw Error('File unavailable')
    const reader=response.body.getReader()
    try{
      yield header
      let remaining=size
      while(true){
        const {done,value}=await reader.read()
        if(done)break
        remaining-=value.length
        if(remaining<0)throw Error('Oversized file')
        yield value
      }
      if(remaining!==0)throw Error('Incomplete file')
    }finally{await reader.cancel()}
  }
  const index=Buffer.concat(directory)
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0)
  end.writeUInt16LE(files.length,8)
  end.writeUInt16LE(files.length,10)
  end.writeUInt32LE(index.length,12)
  end.writeUInt32LE(offset,16)
  yield index
  yield end
}

export function bundleStream(files:string[]){
  const abort=new AbortController()
  const stream=zip(files,abort.signal)
  return new ReadableStream<Uint8Array>({
    async pull(controller){
      const chunk=await stream.next()
      if(chunk.done===true)controller.close()
      else controller.enqueue(chunk.value)
    },
    async cancel(){
      abort.abort()
      await stream.return(undefined)
    }
  })
}
