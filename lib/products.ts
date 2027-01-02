export const volume={id:'vol01',name:'50 Creative Coding Projects',price:199,usdCents:799,mrp:399,file:'Creative-Coding-Vol-01',image:'/vol-01.png',demo:''}
export const originals = [
  {id:'all', name:'All 6', price:59,usdCents:449, file:'All-6', image:'', demo:''},
  {id:'moonbloom', name:'Moonbloom', price:29,usdCents:149, file:'Moonbloom', image:'/moonbloom.jpeg', demo:'https://www.instagram.com/reel/DhrwbUXtaDj/?fqnt=bHJiaXNrNGsxZG8z'},
  {id:'fireworks', name:'Fireworks', price:29,usdCents:149, file:'Fireworks', image:'/fireworks.jpeg', demo:'https://www.instagram.com/reel/Dhn_EvrITaW/?lqvp=a2V5OWVlYnlpYXVz'},
  {id:'newyear', name:'new year source code', price:29,usdCents:149, file:'new year source code', image:'/new-year.jpeg', demo:'https://www.instagram.com/reel/Dhm94bXInw5/?lqvp=MWhrYWRjdmppcmQ5dA=='},
  {id:'night', name:'Night Wings', price:29,usdCents:149, file:'Night-Wings', image:'/0.jpg', demo:'https://www.instagram.com/reel/DhiwkC0xVfg/?hvrq=MW12d25oOWYyc3hpOA=='},
  {id:'bloom', name:'ASCII Bloom', price:29,usdCents:149, file:'ASCII-Bloom', image:'/2.jpg', demo:'https://www.instagram.com/reel/DhdZ6whRMvh/?fqnt=bzEwOTRseHNtanR2'},
  {id:'snow', name:'December Snow', price:29,usdCents:149, file:'December-Snow', image:'/1.jpg', demo:'https://www.instagram.com/reel/Dgt7in5xZ9E/?gwpx=MXdoa2NpaG1oejR0NA=='}
]
export const products=[...originals,volume]
export const singles=originals.slice(1)
export const anyThree={price:49,usdCents:349}
// Only these exact sets can be sold. The canonical ID stays in the order through
// provider callbacks, refunds and re-downloads, even if the display order changes.
export function trioId(ids:string[]){
  return 'pick-'+[...ids].sort().join('-')
}
export const trios=singles.flatMap((a,i)=>singles.slice(i+1).flatMap((b,j)=>
  singles.slice(i+j+2).map(c=>{
    const items=[a,b,c]
    return {...anyThree,id:trioId(items.map(p=>p.id)),items,
      name:'Any 3 · '+items.map(p=>p.name).join(', '),file:'Any-3',image:'',demo:''}
  })
))
export const catalog=[...products,...trios]
export function contents(id:string){
  if(id==='all')return singles
  return trios.find(t=>t.id===id)?.items??products.filter(p=>p.id===id)
}
export function included(purchase:string,item:string){
  return purchase===item || contents(purchase).some(p=>p.id===item)
}
export type Stats = {id:string, buyers:number, stars:number|null, mine:number|null, owned:boolean, direct?:boolean, paypal?:boolean, international?:boolean}

// Ownership limits what can be bought, never whether the offer is shown.
export function availableForTrio(stats:Stats[]){
  return singles.filter(p=>!stats.some(s=>s.owned && included(s.id,p.id)))
}
