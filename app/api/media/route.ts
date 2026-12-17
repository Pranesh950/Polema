import { NextResponse } from 'next/server'
import { currentUser } from '@/lib/auth'
import { db, ensureSchema, hasDb } from '@/lib/db'
import { MAX_CLIP_BYTES, isVideoMime } from '@/lib/media'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ok = (data: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...data })
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })

/** Start a clip upload: the bytes arrive in chunks, the metadata lands here. */
export async function POST(request: Request) {
  if (!hasDb()) return bad('The studio database is not configured yet.', 503)
  await ensureSchema()

  const me = await currentUser()
  if (!me) return bad('Your session expired. Log in again.', 401)

  let payload: Record<string, unknown>
  try {
    payload = (await request.json()) as Record<string, unknown>
  } catch {
    return bad('That upload was malformed.')
  }

  const name = String(payload.name ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120)
  const mime = String(payload.mime ?? '').toLowerCase()
  const size = Number(payload.size)
  const seconds = Number(payload.seconds)
  const width = Number(payload.width)
  const height = Number(payload.height)

  if (name.length < 1) return bad('That file needs a name.')
  if (!isVideoMime(mime)) return bad('Upload a video file: MP4, WebM or MOV.')
  if (!Number.isFinite(size) || size <= 0) return bad('That file looks empty.')
  if (size > MAX_CLIP_BYTES) return bad('Clips are capped at 60 MB. Trim it down first.')

  const sql = db()
  const rows = await sql`
    insert into media (user_id, name, mime, size, seconds, width, height)
    values (
      ${me.id},
      ${name},
      ${mime},
      ${Math.round(size)},
      ${Number.isFinite(seconds) && seconds > 0 ? seconds : null},
      ${Number.isFinite(width) && width > 0 ? Math.round(width) : null},
      ${Number.isFinite(height) && height > 0 ? Math.round(height) : null}
    )
    returning id
  `

  return ok({ id: String(rows[0].id), name, mime, size: Math.round(size) })
}
