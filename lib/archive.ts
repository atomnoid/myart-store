import {download} from './cloud'
import {zipLayout} from './zip'

// Direct links can be opened by older clients and download managers. Validate
// every upstream response before committing a 200 or attachment headers.
export async function openBundle(files:string[]){
  const layout=zipLayout(files)
  const abort=new AbortController()
  const timer=setTimeout(()=>abort.abort(),30000)
  try{
    // Sign first so that open response bodies cannot starve signing requests.
    const urls=await Promise.all(files.map(download))
    const parts=await Promise.all(layout.entries.map(async(entry,i)=>{
      const response=await fetch(urls[i],{cache:'no-store',redirect:'error',signal:abort.signal})
      const length=response.headers.get('content-length')
      if(response.status!==200||!response.body||(length!==null&&Number(length)!==entry.size))
        throw Error('Invalid ZIP response')
      const reader=response.body.getReader()
      const first=await reader.read()
      if(first.done||!first.value.length||first.value.length>entry.size||first.value[0]!==0x50)
        throw Error('Empty or unexpected ZIP')
      return {entry,reader,first}
    }))
    async function* chunks(){
      try{
        for(const {entry,reader,first} of parts){
          yield entry.header
          let remaining=entry.size
          let chunk:ReadableStreamReadResult<Uint8Array>=first
          while(!chunk.done){
            remaining-=chunk.value.byteLength
            if(remaining<0)throw Error('Oversized ZIP')
            yield chunk.value
            chunk=await reader.read()
          }
          if(remaining!==0)throw Error('Incomplete ZIP')
        }
        yield* layout.trailer
      }finally{
        abort.abort()
      }
    }
    const stream=chunks()
    const body=new ReadableStream<Uint8Array>({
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
    return {body,size:layout.size}
  }catch(e){
    abort.abort()
    throw e
  }finally{clearTimeout(timer)}
}
