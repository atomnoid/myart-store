'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import {prepareBundle,PurchaseRequired} from '../lib/prepare-bundle'
import {contents} from '../lib/products'
import {zipLayout} from '../lib/zip'

export function BundleDownload({id,file}:{id:string,file:string}){
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')
  const [ready,setReady]=useState('')
  const active=useRef<AbortController|null>(null)
  const url=useRef('')
  const direct='/api/shop?file='+encodeURIComponent(id)
  const name=file+'.zip'
  const label=useMemo(()=>{
    const items=contents(id)
    const layout=zipLayout(items.map(p=>p.file))
    return 'Download all '+items.length+' · '+(layout.size/1e6).toFixed(1)+' MB ↓'
  },[id])
  useEffect(()=>()=>{
    active.current?.abort()
    if(url.current)URL.revokeObjectURL(url.current)
  },[])

  async function save(){
    if(active.current)return
    const task=new AbortController()
    active.current=task
    setError('')
    try{
      const zip=await prepareBundle(id,task.signal,setProgress)
      if(task.signal.aborted)return
      const link=document.createElement('a')
      url.current=URL.createObjectURL(zip)
      setReady(url.current)
      link.href=url.current
      link.download=name
      document.body.append(link)
      link.click()
      link.remove()
    }catch(e){
      if(!task.signal.aborted)setError(e instanceof PurchaseRequired
        ?'Open the store in the browser you used to pay. You don’t need to buy again.'
        :'Couldn’t verify the complete ZIP. Try again or download the files individually below.')
    }finally{
      active.current=null
      if(!task.signal.aborted)setProgress('')
    }
  }

  return <>
    <a className="cta" href={ready||direct} download={name} aria-busy={!!progress}
      aria-disabled={!!progress} onClick={e=>{
        if(ready)return
        e.preventDefault()
        void save()
      }}>
      {progress?'Preparing ZIP…':ready?'Save verified ZIP ↓':error?'Retry download ↓':label}
    </a>
    <div className="zip-status" role="status">{progress||error||
      (ready?'All files verified. Tap Save if the download didn’t start.':'Keep this window open while we check your files.')}</div>
    {(ready||error)&&<a className="single" href={direct}>Use direct download instead ↓</a>}
    <h3>Individual ZIP files</h3>
  </>
}
