import type {NextConfig} from 'next'
const config:NextConfig = {
  ...(process.env.NEXT_PUBLIC_LOCAL_TEST==='1'?{distDir:'.next-test'}:{}),
  poweredByHeader:false,
  async headers(){
    return [
      // Revalidate the storefront on navigation while retaining cached previews and scripts.
      {source:'/',headers:[{key:'Cache-Control',value:'private, no-cache, max-age=0, must-revalidate'}]},
      {source:'/:path*',headers:[
        {key:'X-Content-Type-Options', value:'nosniff'},
        {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
        {key:'X-Frame-Options',value:'DENY'},
        {key:'Content-Security-Policy',value:"frame-ancestors 'none'; base-uri 'none'; object-src 'none'"}
      ]}
    ]
  }
}
export default config
