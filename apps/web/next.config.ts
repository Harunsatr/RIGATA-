import type { NextConfig } from 'next'
const config: NextConfig = {
  poweredByHeader:false,
  agentRules:false,
  experimental:{ agentUpgrade:false },
  async rewrites() {
    return [{ source:'/api/:path*',destination:'http://127.0.0.1:'+(process.env.API_PORT ?? '4000')+'/:path*' }]
  },
  async headers() {
    return [{ source:'/sw.js', headers:[{ key:'Cache-Control',value:'no-cache' }] }]
  },
}
export default config
