import './style.css'
export const metadata={title:'Clouddrift.h · Creative code',description:'Download creative coding projects and make them your own.'}
export default function Layout({children}:{children:React.ReactNode}){
  return <html lang="en"><body>{children}</body></html>
}
