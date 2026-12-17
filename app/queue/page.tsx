import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Queue · Polema',
  description: 'Scheduling all your social media posts! Coming soon!',
  alternates: { canonical: '/queue' },
}

export default function QueuePage() {
  return (
    <div className="queue">
      <header className="queue__nav">
        <Link className="queue__brand" href="/">
          <span className="queue__mark" aria-hidden="true">
            P
          </span>
          Polema
        </Link>
        <Link className="queue__back" href="/office">
          Office
        </Link>
      </header>
      <main className="queue__main">
        <h1 className="queue__title">Scheduling all your social media posts! Coming soon!</h1>
      </main>
    </div>
  )
}
