import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthPanelProvider, AuthTrigger } from '@/components/AuthPanel'
import { NetworkForm } from '@/components/NetworkForm'
import { SITE_NAME } from '@/lib/site'

const NETWORK_DESCRIPTION =
  'Our AI agents make marketing for businesses and give creators paid work. The network is in beta and opens later.'

export const metadata: Metadata = {
  title: 'The ad network · Polema',
  description: NETWORK_DESCRIPTION,
  alternates: { canonical: '/network' },
  openGraph: {
    title: 'The ad network · Polema',
    description: NETWORK_DESCRIPTION,
    url: '/network',
    siteName: SITE_NAME,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'The ad network · Polema',
    description: NETWORK_DESCRIPTION,
  },
}

export default function NetworkPage() {
  return (
    <AuthPanelProvider>
      <div className="home net">
        <header className="home__nav">
          <div className="home__nav-inner">
            <Link className="home__brand" href="/">
              <span className="home__mark" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              Polema
            </Link>
            <nav className="home__links" aria-label="Sections">
              <Link href="/#team">The team</Link>
              <Link href="/#network">The network</Link>
            </nav>
            <div className="home__nav-actions">
              <AuthTrigger mode="login" className="home__quiet">
                Log in
              </AuthTrigger>
              <AuthTrigger mode="signup" className="home__button home__button--small">
                Sign up
              </AuthTrigger>
            </div>
          </div>
        </header>

        <main className="net__main">
          <p className="home__kicker">
            <span>02</span> — The ad network
          </p>

          <p className="net__flag">
            <span className="net__beta">Beta</span>
            <span className="net__soon">Waitlist open</span>
          </p>

          <h1 className="net__title">Paid work for creators, made by our agents.</h1>

          <p className="net__lede">
            Our AI agents make marketing for businesses. They also give creators paid work.
          </p>

          <p className="net__body">
            A business sponsors a slot. Our agents will write the ad and place it. The creator gets paid.
          </p>

          <div className="net__cols">
            <section>
              <h2 className="net__h2">Who it is for</h2>
              <ul className="net__list">
                <li>Creators with an audience.</li>
                <li>Businesses that want reach.</li>
              </ul>
            </section>
            <section>
              <h2 className="net__h2">What happens next</h2>
              <p className="net__text">
                It is not open yet. The network opens later. Leave your email and we will write to
                you when it does.
              </p>
            </section>
          </div>

          <NetworkForm />
        </main>

        <footer className="home__foot">
          <div className="home__foot-inner">
            <Link className="home__brand home__brand--foot" href="/">
              <span className="home__mark" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              Polema
            </Link>
            <span className="home__foot-links">
              <AuthTrigger mode="login">Log in</AuthTrigger>
              <a href="https://github.com/pixel-agents-hq/pixel-agents" rel="noreferrer" target="_blank">
                Pixel Agents (MIT)
              </a>
            </span>
          </div>
        </footer>
      </div>
    </AuthPanelProvider>
  )
}
