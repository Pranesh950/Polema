'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChatActions } from '@/components/ChatActions'
import { Rich } from '@/components/Rich'
import { RunProgress, type LiveWork, type TeamAgent } from '@/components/RunProgress'
import { channelLabel } from '@/lib/drafts'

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
  live?: LiveWork | null
  team: TeamAgent[]
  queued: { id: string; text: string }[]
  onRemoveQueued: (id: string) => void
  onReorderQueued: (fromId: string, toId: string) => void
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
  onOpenDraft: (id: string) => void
  onOpenBrand: () => void
  firstRun: boolean
  hasBrand: boolean
  starter: { text: string; nonce: number } | null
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

function IconGrip() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      {[7, 12, 17].map((y) => (
        <g key={y} fill="currentColor">
          <circle cx="9" cy={y} r="1.2" />
          <circle cx="15" cy={y} r="1.2" />
        </g>
      ))}
    </svg>
  )
}

function IconPencil() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" {...S} aria-hidden="true">
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <path d="M13.5 6.5l3 3" />
    </svg>
  )
}

function IconTrash() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" {...S} aria-hidden="true">
      <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12M10 11v5M14 11v5" />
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
  live,
  team,
  queued,
  onRemoveQueued,
  onReorderQueued,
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
  onOpenDraft,
  onOpenBrand,
  firstRun,
  hasBrand,
  starter,
  onOpenDoc,
  onUpload,
}: Props) {
  const [draft, setDraft] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [hello, setHello] = useState('Hello')
  const [jump, setJump] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)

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
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = useMemo(() => groupMessages(messages), [messages])
  const threadMode = messages.length > 0 || busy

  // A chat without a title yet has no name to show, so the list skips it.
  const named = useMemo(() => conversations.filter((item) => titleOf(item.title)), [conversations])
  const pinned = named[0] ?? null
  const recents = named.slice(1)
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
    if (!value) return
    setDraft('')
    onSend(value)
  }

  function editQueued(item: { id: string; text: string }) {
    setDraft(item.text)
    onRemoveQueued(item.id)
    window.requestAnimationFrame(() => area.current?.focus())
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
      <button
        type="button"
        className="oc__tool"
        onClick={() => file.current?.click()}
        aria-label="Add a clip"
        title="Add a clip"
      >
        <IconPlus />
      </button>
      <textarea
        id="oc-input"
        ref={area}
        className="oc__input"
        rows={1}
        value={draft}
        placeholder={busy ? 'Queue your next prompt...' : 'What should the team do next?'}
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
      {busy && (
        <button type="button" className="oc__tool" onClick={onStop} aria-label="Stop the answer" title="Stop">
          <IconStop />
        </button>
      )}
      <button
        type="submit"
        className={draft.trim() ? 'oc__send oc__send--on' : 'oc__send'}
        disabled={!draft.trim()}
        aria-label={busy ? 'Queue the message' : 'Send the message'}
        title={busy ? 'Queue' : 'Send'}
      >
        <IconSend />
      </button>
    </form>
  )

  const queueList = queued.length ? (
    <div className="oc__queue" role="list" aria-label="Queued prompts">
      {queued.map((item) => (
        <div
          key={item.id}
          className={`oc__queue-row${dragId === item.id ? ' is-dragging' : ''}`}
          role="listitem"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            if (dragId && dragId !== item.id) onReorderQueued(dragId, item.id)
            setDragId(null)
          }}
        >
          <span
            className="oc__queue-handle"
            draggable
            onDragStart={(event) => {
              setDragId(item.id)
              event.dataTransfer.effectAllowed = 'move'
            }}
            onDragEnd={() => setDragId(null)}
            title="Drag to reorder"
            aria-hidden="true"
          >
            <IconGrip />
          </span>
          <span className="oc__queue-text">{item.text}</span>
          <span className="oc__queue-acts">
            <button
              type="button"
              className="oc__queue-act"
              onClick={() => editQueued(item)}
              aria-label="Edit queued prompt"
              title="Edit"
            >
              <IconPencil />
            </button>
            <button
              type="button"
              className="oc__queue-act"
              onClick={() => onRemoveQueued(item.id)}
              aria-label="Remove queued prompt"
              title="Remove"
            >
              <IconTrash />
            </button>
          </span>
        </div>
      ))}
    </div>
  ) : null

  const guidedStart = (
    <div className="oc__start">
      {hasBrand && (
        <div className="oc__start-row">
          <span className="oc__start-text">Your brand is set. Edit it any time.</span>
          <button type="button" className="oc__start-action" onClick={onOpenBrand}>
            Edit brand
          </button>
        </div>
      )}
      <div className="oc__start-row">
        <span className="oc__start-text">Try one ask. The CMO writes a draft you can edit.</span>
        <button
          type="button"
          className="oc__start-action"
          onClick={() => suggest('Write a launch email for our first customers and save it as a draft.')}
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
          <IconPlus /> New chat
        </button>

        <nav className="oc__nav">
          <a className="oc__row" href="/queue">
            <IconClock /> Queue
          </a>
          <button type="button" className="oc__row" onClick={() => nav(onOpenOffice)}>
            <IconOffice /> Office
          </button>
        </nav>

        {pinned && (
          <div className="oc__group">
            <button
              type="button"
              className={pinned.id === activeId ? 'oc__pin oc__pin--on' : 'oc__pin'}
              onClick={() => {
                onOpenConversation(pinned.id)
                setDrawer(false)
              }}
            >
              {pinned.title}
            </button>
          </div>
        )}

        <div className="oc__group oc__group--grow">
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
        </div>

        <div className="oc__foot">
          <p className="oc__planline">
            Free office · <a href="/?from=office">Upgrade</a>
          </p>
          <div className="oc__account-row">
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

              {queueList}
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
            </header>
            <div className="oc__thread" ref={scroll} onScroll={onScroll}>
              <div className="oc__col">
                {groups.map((group, groupIndex) => (
                  <div key={group.items[0].id} className={`oc__turn oc__turn--${group.author}`}>
                    {group.author === 'agent' &&
                      !groups.slice(0, groupIndex).some((item) => item.author === 'agent') && (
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
                    {!messages.some((message) => message.author === 'agent') && (
                      <p className="oc__who">
                        {name} <span>CMO</span>
                      </p>
                    )}
                    {live ? (
                      <RunProgress live={live} agents={team} />
                    ) : (
                      <>
                        <p className="oc__working">
                          <i aria-hidden="true" />
                          Reading your brief and writing…
                        </p>
                        <p className="sr-only" role="status" aria-live="polite">
                          Reading your brief and writing
                        </p>
                      </>
                    )}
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
                {queueList}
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
