import type { Metadata, Viewport } from 'next'
import './globals.css'
import './industrial.css'
export const metadata: Metadata = {
  title:'RIGATA | Monitoring Kelistrikan', description:'Registry dan monitoring meter RIGATA Multi-UP3',
  manifest:'/manifest.webmanifest', appleWebApp:{ capable:true,title:'RIGATA' },
}
export const viewport: Viewport = { themeColor:'#E7F6FA' }
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><body>{children}</body></html>
}
