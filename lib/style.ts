/** House style for every generated reply, draft and document. */
export const NO_EM_DASH_RULE =
  'Never use em dashes (—) or en dashes (–). Use commas, periods, colons or short sentences instead.'

/**
 * Replace em dashes and en dashes in generated text. A spaced dash becomes a
 * comma, a leading dash becomes a hyphen, and any other dash becomes a hyphen.
 */
export function stripEmDashes(text: string): string {
  return text
    .replace(/(^|\n)[ \t]*[—–][ \t]*/g, '$1- ')
    .replace(/[ \t]+[—–][ \t]+/g, ', ')
    .replace(/[—–]/g, '-')
}

const TOOL_SCHEMA_RE = /\b(title,\s*instruction,\s*role,\s*cadence,\s*times,\s*timezone)\b/i
const BOGUS_STEP_RE = /\b(?:F12|DevTools|Cast session|Recall memory|developer console)\b/i
const PLAN_LINE_RE =
  /^(?:[-*]\s*)?(?:save\s+(?:this|that|it|the)\b.{0,80}\b(?:as|to)\s+(?:a\s+)?draft\.?|create\s+(?:a\s+)?job\s+for\b.{0,140}|review\s+(?:the|this)\b.{0,60}\bwith\s+you\.?|call\s+[a-z_]+\(.*\)\.?)$/i

/**
 * Remove tool-plan lines that some models add to a reply. The owner wants
 * the work itself, not a checklist of actions or tool arguments.
 */
export function stripInternalNarration(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n')
  const kept = lines.filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) return true
    if (TOOL_SCHEMA_RE.test(trimmed)) return false
    if (BOGUS_STEP_RE.test(trimmed)) return false
    if (PLAN_LINE_RE.test(trimmed)) return false
    return true
  })
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
