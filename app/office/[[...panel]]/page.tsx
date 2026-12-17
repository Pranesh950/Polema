import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { after } from 'next/server'
import { currentUser } from '@/lib/auth'
import { db, ensureSchema, hasDb } from '@/lib/db'
import { profileFromRow } from '@/lib/profile'
import { ensureRoster } from '@/lib/roster'
import { connectionStates } from '@/lib/publish/senders'
import { loadBrandSlice } from '@/lib/office-brand'
import { readMonth } from '@/lib/calendar'
import { tickOnUse } from '@/lib/tick'
import { toolStatus } from '@/lib/web'
import type { ConversationData, DraftData, JobData, OfficeData } from '@/lib/types'
import { Office, type Panel } from '../Office'

const PANELS = ['jobs', 'drafts', 'calendar', 'connections', 'brand'] as const

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Your office · Polema',
  alternates: { canonical: '/office' },
}

function SetupNeeded() {
  return (
    <div className="auth">
      <div className="auth__card panel">
        <p className="eyebrow">One thing missing</p>
        <h1>The office has no database</h1>
        <p className="muted">
          Accounts and agents live in Postgres. Add a <code>DATABASE_URL</code> to this project (Vercel →
          Storage → Neon) and the office builds its own tables on the first visit.
        </p>
        <Link className="btn btn--full" href="/">
          Back to the site
        </Link>
      </div>
    </div>
  )
}

export default async function OfficePage({
  params: routeParams,
  searchParams,
}: {
  params: Promise<{ panel?: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  if (!hasDb()) return <SetupNeeded />

  const segments = (await routeParams).panel
  const segment = segments?.[0]
  if (segment && !(PANELS as readonly string[]).includes(segment)) notFound()
  const initialPanel = (segment as Panel | undefined) ?? null

  const params = await searchParams
  const month = readMonth(typeof params.month === 'string' ? params.month : null)

  const me = await currentUser()
  if (!me) {
    const next = `/office${segment ? `/${segment}` : ''}`
    redirect(`/?auth=login&next=${encodeURIComponent(next)}`)
  }

  const sql = db()
  await ensureSchema()
  // Every desk is staffed: fill any gap before the floor is drawn.
  await ensureRoster(sql, me.id)
  // A visit catches up due jobs after the response is sent. Throttled, never blocking.
  after(() => tickOnUse())

  const agentRows = await sql`
    select id, role, name, approved, paused, sprite from agents
    where user_id = ${me.id}
    order by hired_at asc
  `

  const conversationRows = await sql`
    select id, agent_id, title, created_at, updated_at from conversations
    where user_id = ${me.id}
    order by updated_at desc
    limit 100
  `

  const messageRows = await sql`
    select * from (
      select m.id, m.agent_id, m.conversation_id, m.author, m.body
      from messages m
      join agents a on a.id = m.agent_id
      where a.user_id = ${me.id}
      order by m.id desc
      limit 400
    ) recent
    order by id asc
  `

  const mediaRows = await sql`
    select id, name, mime, size, seconds, width, height, created_at from media
    where user_id = ${me.id} and complete = true
    order by created_at desc
    limit 24
  `

  const documentRows = await sql`
    select id, agent_id, title, kind, body, created_at from documents
    where user_id = ${me.id}
    order by created_at desc
    limit 60
  `

  const profileRows = await sql`
    select website, sells, audience, pain, stage, goal, channels, budget, traction, voice, competitors, complete, updated_at
    from office_profiles where user_id = ${me.id} limit 1
  `

  // One brand on screen. Its jobs, drafts, brief and month are the only ones
  // loaded, and every query still carries the owner.
  const slice = await loadBrandSlice(sql, me.id, month)

  const settingsRows = await sql`
    select decor from office_settings where user_id = ${me.id} limit 1
  `
  let decor: string[] = []
  try {
    const parsed = JSON.parse(String(settingsRows[0]?.decor ?? '[]')) as unknown
    if (Array.isArray(parsed)) decor = parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    decor = []
  }

  const conversations: ConversationData[] = conversationRows.map((row) => ({
    id: String(row.id),
    agentId: String(row.agent_id),
    title: String(row.title),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  }))

  const data: OfficeData = {
    me: { email: me.email, company: me.company },
    tools: toolStatus(),
    profile: profileFromRow(profileRows[0]),
    agents: agentRows.map((row) => ({
      id: String(row.id),
      role: String(row.role),
      name: String(row.name),
      approved: Boolean(row.approved),
      paused: Boolean(row.paused),
      sprite: row.sprite === null || row.sprite === undefined ? null : Number(row.sprite),
    })),
    messages: messageRows.map((row) => ({
      id: String(row.id),
      agentId: String(row.agent_id),
      conversationId: row.conversation_id ? String(row.conversation_id) : null,
      author: row.author === 'you' ? 'you' : 'agent',
      body: String(row.body),
    })),
    conversations,
    media: mediaRows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      mime: String(row.mime),
      size: Number(row.size),
      seconds: row.seconds === null || row.seconds === undefined ? null : Number(row.seconds),
      width: row.width === null || row.width === undefined ? null : Number(row.width),
      height: row.height === null || row.height === undefined ? null : Number(row.height),
      createdAt: new Date(String(row.created_at)).toISOString(),
    })),
    documents: documentRows.map((row) => ({
      id: String(row.id),
      agentId: row.agent_id ? String(row.agent_id) : null,
      title: String(row.title),
      kind: String(row.kind),
      body: String(row.body),
      createdAt: new Date(String(row.created_at)).toISOString(),
    })),
    ...slice,
    connections: connectionStates(),
    decor,
  }

  return <Office data={data} initialPanel={initialPanel} />
}
