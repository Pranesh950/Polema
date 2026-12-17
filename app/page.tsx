import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AuthPanelProvider, AuthTrigger } from '@/components/AuthPanel'
import { ChannelRun } from '@/components/ChannelRun'
import { BountyScene, SponsorScene } from '@/components/ConnectScenes'
import { AgreeScene, FindScene, RunScene } from '@/components/CreatorScenes'
import { FlipList } from '@/components/FlipList'
import { BriefScene, ChannelScene, ClaimScene } from '@/components/HowScenes'
import { InView } from '@/components/InView'
import { PixelOffice } from '@/components/PixelOffice'
import { NetworkScene, TeamScene } from '@/components/ProductScenes'
import { VeraChat } from '@/components/VeraChat'
import { currentUser } from '@/lib/auth'
import { ROLES } from '@/lib/roles'
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  alternates: { canonical: '/' },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/icon.svg`,
      description: SITE_DESCRIPTION,
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      publisher: { '@id': `${SITE_URL}/#organization` },
      description: SITE_DESCRIPTION,
    },
  ],
}

const DESKS = [{ sprite: 4 }, { sprite: 1 }, { sprite: 2 }, { sprite: 3 }]

const DESK_ROWS = ROLES.map((role) => ({ id: role.slug, title: role.title }))

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; auth?: string | string[] }>
}) {
  const me = await currentUser()
  const params = await searchParams
  // The product is the chat. Signed-in visitors skip the pitch, unless they came back to read the site.
  const peek = params.from === 'office'
  if (me && !peek) redirect('/office')

  const authParam = typeof params.auth === 'string' ? params.auth : null
  // Sign-up always begins with onboarding, so the old entry point goes there.
  if (authParam === 'signup') redirect('/start')
  const initialAuth = authParam === 'login' ? authParam : null

  return (
    <AuthPanelProvider initialMode={initialAuth}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <div className="home">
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
              <a href="#team">The team</a>
              <a href="#network">The network</a>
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

        <main>
          <section className="home__hero">
            <div className="home__hero-copy">
              <h1 className="home__title">
                A marketing team
                <br />
                you <em>talk to.</em>
              </h1>
              <p className="home__lede">A CMO answers. Specialists do the work.</p>
              <p className="home__two">
                Two things. A team of AI agents that plans and writes your marketing. And an ad
                network for creators that opens later.
              </p>
              <AuthTrigger mode="signup" className="home__button">
                Sign up
              </AuthTrigger>
            </div>

            <div className="home__split">
              <a className="home__card" href="#team">
                <p className="home__card-kicker">
                  <span>01</span> · The AI team
                </p>
                <h2 className="home__card-title">AI agents write the marketing.</h2>
                <p className="home__card-line">
                  Ten specialists. They plan and write drafts in your voice. You talk to the CMO.
                </p>
                <InView className="home__card-art" ariaHidden>
                  <TeamScene />
                </InView>
              </a>
              <a className="home__card" href="#network">
                <p className="home__card-kicker">
                  <span>02</span> · The ad network
                </p>
                <h2 className="home__card-title">An ad network for creators.</h2>
                <p className="home__card-line">
                  In beta and not open yet. A business will post a brief, a creator makes the ad.
                </p>
                <InView className="home__card-art" ariaHidden>
                  <NetworkScene />
                </InView>
              </a>
            </div>

            <div className="home__chat-wrap">
              <VeraChat />
            </div>
          </section>

          <section className="home__half home__team" id="team">
            <p className="home__kicker">
              <span>01</span> · The AI team
            </p>
            <h2 className="home__h2">Manage your agents from one view.</h2>
            <figure className="home__office">
              <PixelOffice agents={DESKS} />
            </figure>
            <p className="home__half-line">
              This is the team that makes the content. Each one owns a job and hands back finished
              work.
            </p>
            <FlipList rows={DESK_ROWS} />
          </section>

          <section className="home__half home__network" id="network">
            <div className="home__head">
              <p className="home__kicker">
                <span>02</span> · The ad network
              </p>
              <p className="home__half-line">
                Now the same agents do the matching. Think of an ad network, but the ads are made by
                creators and the agents run the deal. It is in beta and not open yet.
              </p>
            </div>

            <div className="home__part">
              <p className="home__sub">
                <span>2.1</span> How it works
              </p>
              <h2 className="home__h2">Post a brief. A creator makes the ad.</h2>
              <p className="home__networks-lede">
                When the network opens: you say what you need, a creator says yes, the ad runs.
              </p>
              <ol className="home__how">
                <li>
                  <InView className="home__how-art" ariaHidden>
                    <BriefScene />
                  </InView>
                  <span className="home__how-title">You post the brief.</span>
                </li>
                <li>
                  <InView className="home__how-art" ariaHidden>
                    <ClaimScene />
                  </InView>
                  <span className="home__how-title">A creator claims it.</span>
                </li>
                <li>
                  <InView className="home__how-art" ariaHidden>
                    <ChannelScene />
                  </InView>
                  <span className="home__how-title">The ad runs.</span>
                </li>
              </ol>
              <ChannelRun />
            </div>

            <div className="home__part home__part--band home__connect">
              <div className="home__connect-inner">
                <p className="home__sub">
                  <span>2.2</span> The creators
                </p>
                <h2>Your agents will connect you with creators, agree the fee and run the campaign.</h2>
                <p className="home__connect-lede">
                  They will find the right people, negotiate the price and keep the ads moving.
                </p>
                <ol className="home__connect-steps">
                  <li>
                    <InView className="home__connect-step-art" ariaHidden>
                      <FindScene />
                    </InView>
                    <span className="home__connect-step-label">Find</span>
                    <p className="home__connect-step-line">
                      Your agents will match you with creators who fit the brand.
                    </p>
                  </li>
                  <li>
                    <InView className="home__connect-step-art" ariaHidden>
                      <AgreeScene />
                    </InView>
                    <span className="home__connect-step-label">Agree</span>
                    <p className="home__connect-step-line">They will negotiate the fee and the brief.</p>
                  </li>
                  <li>
                    <InView className="home__connect-step-art" ariaHidden>
                      <RunScene />
                    </InView>
                    <span className="home__connect-step-label">Run</span>
                    <p className="home__connect-step-line">
                      They will run the campaign and track the results.
                    </p>
                  </li>
                </ol>
              </div>
            </div>

            <div className="home__part home__part--band home__ways">
              <div className="home__connect-inner">
                <p className="home__sub">
                  <span>2.3</span> Bounty or sponsor
                </p>
                <h2>Pick a bounty or a sponsor.</h2>
                <div className="home__ways-grid">
                  <article className="home__way">
                    <p className="home__way-label">Bounty · short term</p>
                    <p className="home__way-line">One brief, one ad, one payment.</p>
                    <InView className="home__way-art" ariaHidden>
                      <BountyScene />
                    </InView>
                    <ul className="home__way-list">
                      <li>You post the brief and the budget.</li>
                      <li>Creators claim it. You pick one.</li>
                      <li>It goes out and you pay once.</li>
                    </ul>
                  </article>
                  <article className="home__way">
                    <p className="home__way-label">Sponsor · long term</p>
                    <p className="home__way-line">
                      One creator, a set number of posts, paid each month.
                    </p>
                    <InView className="home__way-art" ariaHidden>
                      <SponsorScene />
                    </InView>
                    <ul className="home__way-list">
                      <li>You take a slot on a creator&apos;s calendar.</li>
                      <li>Your brand goes in the post, every time.</li>
                      <li>You pay each month. Cancel with notice.</li>
                    </ul>
                  </article>
                </div>
              </div>
            </div>
          </section>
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
