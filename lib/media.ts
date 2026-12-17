/** Upload rules shared by the studio UI and the media routes. */

export const MAX_CLIP_BYTES = 60 * 1024 * 1024
/** One chunk must stay under the 4.5 MB serverless body limit after base64. */
export const CHUNK_BYTES = 2_400_000

const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/ogg']

export function isVideoMime(mime: string): boolean {
  return VIDEO_TYPES.includes(mime) || mime.startsWith('video/')
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

export function formatSeconds(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '-'
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

/** "0:24" or "24s" from a stored numeric seconds value. */
export function clipLength(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return 'unknown length'
  return `${Math.round(seconds)}s`
}

export function aspectLabel(width?: number | null, height?: number | null): string {
  if (!width || !height) return 'clip'
  if (Math.abs(width / height - 16 / 9) < 0.06) return '16:9'
  if (Math.abs(width / height - 9 / 16) < 0.06) return '9:16'
  if (Math.abs(width / height - 1) < 0.06) return '1:1'
  if (Math.abs(width / height - 4 / 5) < 0.06) return '4:5'
  return `${width}×${height}`
}
