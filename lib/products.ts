export const volume={id:'vol01',name:'50 Creative Coding Projects',price:199,usdCents:799,mrp:399,file:'Creative-Coding-Vol-01',image:'/vol-01.png',demo:''}
export const originals = [
  {id:'all', name:'All 5', price:59,usdCents:449, file:'All-5', image:'', demo:''},
  {id:'fireworks', name:'Fireworks', price:29,usdCents:149, file:'Fireworks', image:'/fireworks.jpeg', demo:'https://www.instagram.com/reel/Dhn_EvrITaW/?lqvp=a2V5OWVlYnlpYXVz'},
  {id:'newyear', name:'new year source code', price:29,usdCents:149, file:'new year source code', image:'/new-year.jpeg', demo:'https://www.instagram.com/reel/Dhm94bXInw5/?lqvp=MWhrYWRjdmppcmQ5dA=='},
  {id:'night', name:'Night Wings', price:29,usdCents:149, file:'Night-Wings', image:'/0.jpg', demo:'https://www.instagram.com/reel/DhiwkC0xVfg/?hvrq=MW12d25oOWYyc3hpOA=='},
  {id:'bloom', name:'ASCII Bloom', price:29,usdCents:149, file:'ASCII-Bloom', image:'/2.jpg', demo:'https://www.instagram.com/reel/DhdZ6whRMvh/?fqnt=bzEwOTRseHNtanR2'},
  {id:'snow', name:'December Snow', price:29,usdCents:149, file:'December-Snow', image:'/1.jpg', demo:'https://www.instagram.com/reel/Dgt7in5xZ9E/?gwpx=MXdoa2NpaG1oejR0NA=='}
]
export const products=[...originals,volume]
export function included(purchase:string,item:string){
  return purchase===item || (purchase==='all' && originals.some(p=>p.id===item))
}
export type Stats = {id:string, buyers:number, stars:number|null, mine:number|null, owned:boolean, paypal?:boolean, international?:boolean}
