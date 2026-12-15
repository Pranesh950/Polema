import type { Metadata, Viewport } from 'next'
import { Source_Serif_4 } from 'next/font/google'
import './globals.css'
import './chat.css'

export const metadata: Metadata = {
  title: 'Polema: a marketing team you talk to',
  description:
    'A CMO answers your messages and nine specialist desks write plans and drafts in your brand voice. Review, edit and export them from your office.',
}

export const viewport: Viewport = {
  themeColor: '#fdf3e8',
  interactiveWidget: 'resizes-content',
}

// The start page keeps its serif titles. The chat uses the local faces below.
const serif = Source_Serif_4({
  subsets: ['latin'],
  weight: 'variable',
  variable: '--font-serif',
  display: 'swap',
})

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={serif.variable}>
      <body>{children}</body>
    </html>
  )
}
