'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChatActions } from '@/components/ChatActions'
import { Rich } from '@/components/Rich'
import { channelLabel } from '@/lib/drafts'
import { talkingAs } from '@/lib/brands'

type ChatMsg = {
  id: string
  author: 'you' | 'agent'
  body: string
  action?: { type: 'brand'; label: string }
}
type Conversation = { id: string; title: string; updatedAt: string }
type Doc = { id: string; title: string; kind: string; createdAt: string }

type Props = {
  name: string
  company: string
  messages: ChatMsg[]
  conversations: Conversation[]
  activeId: string | null
  busy: boolean
  failedIds: string[]
  error: string | null
  documents: Doc[]
  jobCards?: Record<string, { id: string; title: string; when: string }[]>
  draftCards?: Record<string, { id: string; title: string; channel: string }[]>
  uploading: { name: string; pct: number } | null
  renderTrace?: (id: string) => ReactNode
  documentNode?: ReactNode
  onSend: (text: string) => void
  onStop: () => void
  onRetry: (text: string) => void
  onNewChat: () => void
  onOpenConversation: (id: string) => void
  onOpenOffice: () => void
  onOpenStudio: () => void
  onOpenSettings: () => void
  onOpenJobs: () => void
  onOpenDrafts: () => void
  onOpenCalendar: () => void
  onOpenDraft: (id: string) => void
  onOpenConnections: () => void
  onOpenBrand: () => void
  brands: { id: string; name: string; current: boolean }[]
  archivedBrands: { id: string; name: string }[]
  currentBrand: string
  firstRun: boolean
  hasBrand: boolean
  starter: { text: string; nonce: number } | null
  brandError?: string
  onSelectBrand: (id: string) => void
  onNewBrand: () => void
  onArchiveBrand: (id: string) => void
  onRestoreBrand: (id: string) => void
  onOpenDoc: (id: string) => void
  onUpload: (file: File) => void
}

/* ---------- icons: one stroke weight, 18 px, same column ---------- */

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function IconPlus() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function IconSearch() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.6-3.6" />
    </svg>
  )
}

function IconOffice() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M4 20V7.5L12 3l8 4.5V20" />
      <path d="M4 20h16M9 20v-5h6v5" />
    </svg>
  )
}

function IconClock() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5l3 1.8" />
    </svg>
  )
}

function IconCalendar() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <rect x="4" y="5.5" width="16" height="14" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      <path d="M8 13.5h2M13.5 13.5h2M8 16.5h2M13.5 16.5h2" />
    </svg>
  )
}

function IconDraft() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M6 3.5h8l4.5 4.5v12.5H6z" />
      <path d="M14 3.5V8h4.5" />
      <path d="M9 12h6M9 15.5h6M9 19h4" />
    </svg>
  )
}

function IconBrand() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8-4.3-4.1 5.9-.9z" />
    </svg>
  )
}

function IconPlug() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M9 3v5M15 3v5" />
      <path d="M6 8h12v2a6 6 0 0 1-12 0z" />
      <path d="M12 16v5" />
    </svg>
  )
}

function IconNetwork() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <circle cx="12" cy="12" r="2.4" />
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="6" r="2" />
      <circle cx="5" cy="18" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="M6.6 7.2l3.4 3.2M17.4 7.2L14 10.4M6.6 16.8L10 13.6M17.4 16.8L14 13.6" />
    </svg>
  )
}

function IconChat() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M20 15a2 2 0 0 1-2 2H9l-4 3.5V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2z" />
    </svg>
  )
}

function IconChevron() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" {...S} aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

function IconMenu() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" {...S} aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  )
}

function IconSend() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  )
}

function IconStop() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="1.6" fill="currentColor" />
    </svg>
  )
}

function IconGear() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" {...S} aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.4-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.2a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4z" />
    </svg>
  )
}

/* ---------- helpers ---------- */

/** A chat keeps its title once the first message names it. */
function titleOf(value: string): string {
  const title = value.trim()
  return title && title.toLowerCase() !== 'new chat' ? title : ''
}

function day(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const same = date.toDateString() === now.toDateString()
  if (same) return 'Today'
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

function groupMessages(messages: ChatMsg[]): Array<{ author: 'you' | 'agent'; items: ChatMsg[] }> {
  const out: Array<{ author: 'you' | 'agent'; items: ChatMsg[] }> = []
  for (const message of messages) {
    const last = out[out.length - 1]
    if (last && last.author === message.author) last.items.push(message)
    else out.push({ author: message.author, items: [message] })
  }
  return out
}

function greetingWord(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export function OfficeChat({
  name,
  company,
  messages,
  conversations,
  activeId,
  busy,
  failedIds,
  error,
  documents,
  jobCards,
  draftCards,
  uploading,
  renderTrace,
  documentNode,
  onSend,
  onStop,
  onRetry,
  onNewChat,
  onOpenConversation,
  onOpenOffice,
  onOpenStudio,
  onOpenSettings,
  onOpenJobs,
  onOpenDrafts,
  onOpenCalendar,
  onOpenDraft,
  onOpenConnections,
  onOpenBrand,
  brands,
  archivedBrands,
  currentBrand,
  firstRun,
  hasBrand,
  starter,
  brandError,
  onSelectBrand,
  onNewBrand,
  onArchiveBrand,
  onRestoreBrand,
  onOpenDoc,
  onUpload,
}: Props) {
  const [draft, setDraft] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [hello, setHello] = useState('Hello')
  const [jump, setJump] = useState(false)
  const [brandOpen, setBrandOpen] = useState(false)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [confirmBrand, setConfirmBrand] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)

  const area = useRef<HTMLTextAreaElement | null>(null)
  const scroll = useRef<HTMLDivElement | null>(null)
  const stick = useRef(true)
  const file = useRef<HTMLInputElement | null>(null)

  useEffect(() => setHello(greetingWord()), [])

  // A guided start or an empty state fills the composer, never sends for you.
  useEffect(() => {
    if (!starter) return
    setDraft(starter.text)
    area.current?.focus()
  }, [starter?.nonce])

  // Escape closes the phone drawer and the small menus before anything else.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setDrawer(false)
      setSearchOpen(false)
      setBrandOpen(false)
      setConfirmBrand(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = useMemo(() => groupMessages(messages), [messages])
  const threadMode = messages.length > 0 || busy

  // A chat without a title yet has no name to show, so the list skips it.
  const named = useMemo(() => conversations.filter((item) => titleOf(item.title)), [conversations])
  const pinned = named[0] ?? null
  const recents = useMemo(() => {
    const rest = named.slice(1)
    if (!query.trim()) return rest
    const needle = query.trim().toLowerCase()
    return rest.filter((item) => item.title.toLowerCase().includes(needle))
  }, [named, query])
  const activeTitle =
    titleOf(conversations.find((item) => item.id === activeId)?.title ?? '') || `${name} · CMO`

  useEffect(() => {
    const element = scroll.current
    if (!element) return
    element.scrollTop = element.scrollHeight
  }, [messages.length, busy])

  useEffect(() => {
    const element = scroll.current
    if (!element) return
    if (stick.current) element.scrollTop = element.scrollHeight
  }, [draft])

  function fitInput() {
    const element = area.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`
  }

  useEffect(fitInput, [draft])

  function submit() {
    const value = draft.trim()
    if (!value || busy) return
    setDraft('')
    onSend(value)
  }

  function suggest(text: string) {
    setDraft(text)
    area.current?.focus()
  }

  /** A sidebar choice also closes the phone drawer, so the result is in view. */
  function nav(action: () => void) {
    setDrawer(false)
    action()
  }

  function onScroll() {
    const element = scroll.current
    if (!element) return
    const near = element.scrollHeight - element.scrollTop - element.clientHeight < 90
    stick.current = near
    setJump(!near)
    setScrolled(element.scrollTop > 8)
  }

  const composer = (
    <>
    <form
      className="oc__composer"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label className="sr-only" htmlFor="oc-input">
        Message {name}
      </label>
      <textarea
        id="oc-input"
        ref={area}
        className="oc__input"
        rows={1}
        value={draft}
        placeholder="What should the team do next?"
        onChange={(event) => {
          setDraft(event.target.value)
          fitInput()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
      />

      <div className="oc__bar">
        <button
          type="button"
          className="oc__tool"
          onClick={() => file.current?.click()}
          aria-label="Add a clip"
          title="Add a clip"
        >
          <IconPlus />
        </button>

        <div className="oc__bar-right">
          <button
            type="button"
            className="oc__tool oc__tool--tiny"
            onClick={onOpenStudio}
            aria-label="Open the studio"
            title="Studio"
          >
            <IconChevron />
          </button>
          {busy ? (
            <button type="button" className="oc__tool" onClick={onStop} aria-label="Stop the answer" title="Stop">
              <IconStop />
            </button>
          ) : (
            <button
              type="submit"
              className={draft.trim() ? 'oc__send oc__send--on' : 'oc__send'}
              disabled={!draft.trim()}
              aria-label="Send the message"
              title="Send"
            >
              <IconSend />
            </button>
          )}
        </div>
      </div>
    </form>
    <p className="oc__brand-line">
      {talkingAs(currentBrand)}
      {!hasBrand && (
        <button type="button" className="oc__brand-line-action" onClick={onOpenBrand}>
          Set up brand
        </button>
      )}
    </p>
    </>
  )

  const guidedStart = (
    <div className="oc__start">
      <p className="oc__start-title">Start here</p>
      <div className="oc__start-row">
        <span className="oc__start-num" aria-hidden="true">1</span>
        <span className="oc__start-text">
          {hasBrand ? 'Your brand is set. Edit it any time.' : 'Set your brand so the writing sounds like you.'}
        </span>
        <button type="button" className="oc__chip" onClick={onOpenBrand}>
          {hasBrand ? 'Edit brand' : 'Set up brand'}
        </button>
      </div>
      <div className="oc__start-row">
        <span className="oc__start-num" aria-hidden="true">2</span>
        <span className="oc__start-text">Try one ask. The CMO writes a draft you can edit.</span>
        <button
          type="button"
          className="oc__chip"
          onClick={() => suggest('Write a launch email for our first customers and save it as a draft.')}
          disabled={!hasBrand}
          title={hasBrand ? undefined : 'Set your brand first'}
        >
          Use this ask
        </button>
      </div>
    </div>
  )

  const metaRow = (
    <div className="oc__meta">
      <button type="button" className="oc__meta-chip" onClick={onOpenStudio}>
        Studio <IconChevron />
      </button>
      <p className="oc__meta-model">
        <b>{name}</b> <span>CMO</span>
      </p>
    </div>
  )

  return (
    <div
      className={['oc', drawer ? 'oc--drawer' : ''].join(' ').trim()}
    >
      <aside className="oc__side" aria-label="Chat menu">
        <div className="oc__brand">
          <span className="oc__mark" aria-hidden="true">
            P
          </span>
          <span className="oc__word">Polema</span>
        </div>

        <button type="button" className="oc__new" onClick={onNewChat} disabled={busy}>
          <IconPlus /> New
        </button>

        <nav className="oc__nav">
          <button
            type="button"
            className={searchOpen ? 'oc__row oc__row--on' : 'oc__row'}
            onClick={() => setSearchOpen((value) => !value)}
            aria-pressed={searchOpen}
          >
            <IconSearch /> Search
          </button>
          {searchOpen && (
            <input
              className="oc__search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              autoFocus
            />
          )}
          <button type="button" className="oc__row" onClick={() => nav(onOpenOffice)}>
            <IconOffice /> Office
          </button>
          <div className="oc__brand">
            <button
              type="button"
              className={['oc__row', 'oc__brand-toggle', brandOpen ? 'is-open' : ''].join(' ').trim()}
              onClick={() => {
                if (!brands.length) {
                  onOpenBrand()
                  return
                }
                setBrandOpen((open) => !open)
                setConfirmBrand(null)
              }}
              aria-expanded={brands.length ? brandOpen : undefined}
              aria-label={`Brand: ${currentBrand || 'No brand yet — set one up'}`}
            >
              <IconBrand />
              <span className="oc__brand-name">{currentBrand || 'No brand yet — set one up'}</span>
              <IconChevron />
            </button>

            {brandError && <p className="oc__brand-error">{brandError}</p>}

            {brandOpen && (
              <div className="oc__brand-list">
                {brands.length === 0 && (
                  <button
                    type="button"
                    className="oc__row oc__brand-new"
                    onClick={() => {
                      setBrandOpen(false)
                      onOpenBrand()
                    }}
                  >
                    <IconPlus /> Set up a brand
                  </button>
                )}
                {brands.map((brand) => (
                  <div className="oc__brand-row" key={brand.id}>
                    {confirmBrand === brand.id ? (
                      <>
                        <span className="oc__brand-ask">Archive?</span>
                        <button
                          type="button"
                          className="oc__brand-act"
                          onClick={() => {
                            setConfirmBrand(null)
                            setBrandOpen(false)
                            onArchiveBrand(brand.id)
                          }}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          className="oc__brand-act oc__brand-act--quiet"
                          onClick={() => setConfirmBrand(null)}
                        >
                          No
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={['oc__brand-pick', brand.current ? 'is-current' : ''].join(' ').trim()}
                          onClick={() => {
                            setBrandOpen(false)
                            if (!brand.current) onSelectBrand(brand.id)
                          }}
                        >
                          <span className="oc__brand-tick" aria-hidden="true">
                            {brand.current ? '✓' : ''}
                          </span>
                          {brand.name}
                        </button>
                        <button
                          type="button"
                          className="oc__brand-x"
                          onClick={() => setConfirmBrand(brand.id)}
                          aria-label={`Archive ${brand.name}`}
                          title={`Archive ${brand.name}`}
                        >
                          ×
                        </button>
                      </>
                    )}
                  </div>
                ))}

                {brands.length > 0 && (
                  <button
                    type="button"
                    className="oc__row oc__brand-new"
                    onClick={() => {
                      setBrandOpen(false)
                      onNewBrand()
                    }}
                  >
                    <IconPlus /> New brand
                  </button>
                )}

                <button
                  type="button"
                  className="oc__brand-more"
                  onClick={() => setArchivedOpen((open) => !open)}
                >
                  Show archived
                </button>
                {archivedOpen &&
                  archivedBrands.map((brand) => (
                    <div className="oc__brand-row" key={brand.id}>
                      <span className="oc__brand-pick is-muted">{brand.name}</span>
                      <button
                        type="button"
                        className="oc__brand-act"
                        onClick={() => {
                          setBrandOpen(false)
                          onRestoreBrand(brand.id)
                        }}
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                {archivedOpen && archivedBrands.length === 0 && (
                  <p className="oc__brand-empty">No archived brands.</p>
                )}
              </div>
            )}
          </div>

          <button type="button" className="oc__row" onClick={() => nav(onOpenJobs)}>
            <IconClock /> Jobs
          </button>
          <button type="button" className="oc__row" onClick={() => nav(onOpenDrafts)}>
            <IconDraft /> Drafts
          </button>
          <button type="button" className="oc__row" onClick={() => nav(onOpenCalendar)}>
            <IconCalendar /> Calendar
          </button>
          <button type="button" className="oc__row" onClick={() => nav(onOpenConnections)}>
            <IconPlug /> Connections
          </button>
          <button type="button" className="oc__row" onClick={() => nav(onOpenBrand)}>
            <IconBrand /> Brand
          </button>
          <a className="oc__row" href="/network">
            <IconNetwork /> Ad network <span className="oc__beta">Beta</span>
          </a>
        </nav>

        <div className="oc__group">
          <p className="oc__group-label">
            Pinned <IconChevron />
          </p>
          {pinned ? (
            <button
              type="button"
              className={pinned.id === activeId ? 'oc__pin oc__pin--on' : 'oc__pin'}
              onClick={() => {
                onOpenConversation(pinned.id)
                setDrawer(false)
              }}
            >
              <IconChat />
              <span>{pinned.title}</span>
            </button>
          ) : (
            <p className="oc__hint">Pin a chat to keep it here.</p>
          )}
        </div>

        <div className="oc__group oc__group--grow">
          {recents.length > 0 && (
            <p className="oc__group-label">
              Recents <IconChevron />
            </p>
          )}
          {named.length === 0 && <p className="oc__hint">No chats yet.</p>}
          {recents.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              className={conversation.id === activeId ? 'oc__recent oc__recent--on' : 'oc__recent'}
              onClick={() => {
                onOpenConversation(conversation.id)
                setDrawer(false)
              }}
              title={conversation.title}
            >
              {conversation.title}
            </button>
          ))}
          {named.length > 1 && recents.length === 0 && <p className="oc__hint">No chat matches that.</p>}
        </div>

        <div className="oc__foot">
          <p className="oc__planline">
            Free office · <a href="/?from=office">Upgrade</a>
          </p>
          <div className="oc__account-row">
            <span className="oc__avatar" aria-hidden="true">
              {company.slice(0, 1).toUpperCase()}
            </span>
            <span className="oc__company">{company}</span>
            <button type="button" className="oc__icon" onClick={() => nav(onOpenSettings)} aria-label="Open settings">
              <IconGear />
            </button>
          </div>
        </div>
      </aside>

      {drawer && <button type="button" className="oc__scrim" onClick={() => setDrawer(false)} aria-label="Close the menu" />}

      <main className="oc__main">
        {!threadMode && (
          <header className="oc__top">
            <button type="button" className="oc__menu" onClick={() => setDrawer(true)} aria-label="Open the menu">
              <IconMenu />
            </button>
            <button type="button" className="oc__avatar oc__avatar--btn" onClick={onOpenSettings} aria-label="Open settings">
              {company.slice(0, 1).toUpperCase()}
            </button>
          </header>
        )}

        {!threadMode ? (
          <div className="oc__hero">
            <div className="oc__hero-inner">
              <h1 className="oc__greeting">
                {hello}, {company}
              </h1>
              <p className="oc__quiet">
                Ask {name} what to make. She plans it and the team writes drafts you can edit and
                export. Polema does not connect to other apps or post for you yet.
              </p>

              {firstRun && guidedStart}

              {composer}
              {metaRow}
              <div className="oc__chips">
                {['Plan my next 30 days', 'Write a launch email', 'Fix a weak landing page'].map(
                  (text) => (
                    <button type="button" key={text} className="oc__chip" onClick={() => suggest(text)}>
                      {text}
                    </button>
                  ),
                )}
              </div>
              {uploading && (
                <p className="oc__upload">
                  {uploading.name} · {uploading.pct}%
                </p>
              )}

              {documents.length > 0 && (
                <section className="oc__artifacts" aria-label="Recent deliverables">
                  <div className="oc__artifacts-head">
                    <h2>Recent deliverables</h2>
                    <button type="button" className="oc__link" onClick={onOpenStudio}>
                      View all
                    </button>
                  </div>
                  <ul className="oc__doc-list">
                    {documents.slice(0, 3).map((doc) => (
                      <li key={doc.id}>
                        <button type="button" className="oc__doc" onClick={() => onOpenDoc(doc.id)}>
                          <span className="oc__doc-title">{doc.title}</span>
                          <span className="oc__doc-date">{day(doc.createdAt)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <input
                ref={file}
                type="file"
                accept="video/*"
                hidden
                onChange={(event) => {
                  const next = event.target.files?.[0]
                  event.currentTarget.value = ''
                  if (next) onUpload(next)
                }}
              />
            </div>
          </div>
        ) : (
          <>
            <header className={scrolled ? 'oc__head oc__head--on' : 'oc__head'}>
              <button type="button" className="oc__menu oc__menu--head" onClick={() => setDrawer(true)} aria-label="Open the menu">
                <IconMenu />
              </button>
              <p className="oc__title">{activeTitle}</p>
              <button type="button" className="oc__avatar oc__avatar--btn" onClick={onOpenSettings} aria-label="Open settings">
                {company.slice(0, 1).toUpperCase()}
              </button>
            </header>
            <div className="oc__thread" ref={scroll} onScroll={onScroll}>
              <div className="oc__col">
                {groups.map((group) => (
                  <div key={group.items[0].id} className={`oc__turn oc__turn--${group.author}`}>
                    {group.author === 'agent' && (
                      <p className="oc__who">
                        {name} <span>CMO</span>
                      </p>
                    )}
                    {group.author === 'agent' && renderTrace?.(group.items[0].id)}
                    {group.items.map((message) =>
                      group.author === 'you' ? (
                        <div key={message.id} className="oc__mine">
                          <div className={failedIds.includes(message.id) ? 'oc__bubble oc__bubble--failed' : 'oc__bubble'}>
                            {message.body}
                          </div>
                          {failedIds.includes(message.id) && (
                            <p className="oc__failed">
                              Not sent.
                              <button type="button" onClick={() => onRetry(message.body)}>
                                Retry
                              </button>
                            </p>
                          )}
                        </div>
                      ) : (
                        <div key={message.id} className="oc__answer">
                          <div className="oc__text">
                            <Rich text={message.body} />
                          </div>
                          <ChatActions
                            text={message.body}
                            onRetry={onRetry ? () => onRetry(group.items[0].body) : undefined}
                          />
                          {message.action?.type === 'brand' ? (
                            <button type="button" className="oc__action" onClick={onOpenBrand}>
                              {message.action.label}
                            </button>
                          ) : null}
                          {jobCards?.[message.id]?.length ? (
                            <div className="oc__jobcards">
                              {jobCards[message.id].map((job) => (
                                <button key={job.id} type="button" className="oc__jobcard" onClick={onOpenJobs}>
                                  <span className="oc__jobcard-title">{job.title}</span>
                                  <span className="oc__jobcard-meta">{job.when}</span>
                                  <IconChevron />
                                </button>
                              ))}
                            </div>
                          ) : null}
                          {draftCards?.[message.id]?.length ? (
                            <div className="oc__jobcards">
                              {draftCards[message.id].map((draft) => (
                                <button
                                  key={draft.id}
                                  type="button"
                                  className="oc__jobcard"
                                  onClick={() => onOpenDraft(draft.id)}
                                >
                                  <span className="oc__jobcard-title">{draft.title}</span>
                                  <span className="oc__jobcard-meta">{channelLabel(draft.channel)} · Draft</span>
                                  <IconChevron />
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ),
                    )}
                  </div>
                ))}

                {firstRun && messages.length <= 1 && guidedStart}

                {busy && (
                  <div className="oc__turn oc__turn--agent">
                    <p className="oc__who">
                      {name} <span>CMO</span>
                    </p>
                    <p className="oc__working">
                      <i aria-hidden="true" />
                      Reading your brief and writing…
                    </p>
                    <p className="sr-only" role="status" aria-live="polite">
                      Reading your brief and writing
                    </p>
                  </div>
                )}

                {error && (
                  <div className="oc__error" role="alert">
                    <span>{error}</span>
                  </div>
                )}

                {documentNode}
              </div>
            </div>

            {jump && (
              <button
                type="button"
                className="oc__jump"
                onClick={() => {
                  const element = scroll.current
                  if (element) element.scrollTop = element.scrollHeight
                  stick.current = true
                  setJump(false)
                }}
                aria-label="Jump to the latest message"
              >
                <IconChevron />
              </button>
            )}

            <div className="oc__dock">
              <div className="oc__dock-inner">
                {composer}
                {metaRow}
                {uploading && (
                  <p className="oc__upload">
                    {uploading.name} · {uploading.pct}%
                  </p>
                )}
                <p className="oc__note">{name} can make mistakes. Check the work.</p>
              </div>
            </div>
            <input
              ref={file}
              type="file"
              accept="video/*"
              hidden
              onChange={(event) => {
                const next = event.target.files?.[0]
                event.currentTarget.value = ''
                if (next) onUpload(next)
              }}
            />
          </>
        )}
      </main>
    </div>
  )
}
