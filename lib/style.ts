/** House style for every generated reply, draft and document. */
export const NO_EM_DASH_RULE =
  'Never use em dashes (—) or en dashes (–). Use commas, periods, colons or short sentences instead.'

export const NO_EMOJI_RULE = 'Never use emojis or emoticons. Write plain text only.'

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

const EMOJI_RE =
  /(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0E\uFE0F\u20E3])+[ \t]?/gu

/** Remove emojis and the gap they leave behind. Code indentation stays intact. */
export function stripEmojis(text: string): string {
  return text.replace(EMOJI_RE, '').replace(/[ \t]+([,.!?;:])/g, '$1')
}

const TOOL_SCHEMA_RE = /\b(title,\s*instruction,\s*role,\s*cadence,\s*times,\s*timezone)\b/i
const BOGUS_STEP_RE = /\b(?:F12|DevTools|Cast session|Recall memory|developer console)\b/i
const PLAN_LINE_RE =
  /^(?:[-*]\s*)?(?:save\s+(?:this|that|it|the)\b.{0,80}\b(?:as|to)\s+(?:a\s+)?draft\.?|create\s+(?:a\s+)?job\s+for\b.{0,140}|review\s+(?:the|this)\b.{0,60}\bwith\s+you\.?|call\s+[a-z_]+\(.*\)\.?)$/i

const THINK_BLOCK_RE = /<think>[\s\S]*?<\/think>/gi
const META_REASONING_RE =
  /^(?:[-*]\s*)?(?:\*{1,2})?(?:internal\s+)?(?:reasoning|thought process|thoughts|thinking|scratchpad|analysis|my plan|how i (?:will|'ll) answer)(?:\*{1,2})?\s*:/i
const META_HEADING_RE =
  /^(?:#{1,6}\s+|\*\*)?(?:internal\s+)?(?:reasoning|thought process|thinking|scratchpad)(?:\*\*)?\s*:?\s*$/i
const META_INTRO_RE =
  /^(?:[-*]\s*)?(?:here(?:'s| is)|below is)\s+(?:my|the)\s+(?:reasoning|thought process|thinking|plan|analysis)\b/i
const THINK_ASIDE_RE =
  /^(?:[-*]\s*)?(?:let me|let's|i (?:will|'ll|am going to|'m going to)|i should|i need to|first,?\s+i(?:'ll| will| need to| should))\s+(?:think|plan|reason|figure out|work through|break (?:this|it) down|analy[sz]e|review the (?:request|prompt|question)|check what (?:the user|they)|call (?:the )?[a-z_]+(?:\(| tool| function)|search the web for)\b/i
const FORCED_NEXT_RE = /^(?:#{1,6}\s+|\*\*)?(?:next move|next moves|next 7 days)(?:\*\*)?\s*:?\s*$/i

/**
 * Remove tool-plan lines and reasoning that some models add to a reply. The
 * owner wants the finished answer, not a checklist, a plan or a thought log.
 */
export function stripInternalNarration(text: string): string {
  const lines = text.replace(/\r/g, '').replace(THINK_BLOCK_RE, '').split('\n')
  const filtered = lines.filter((line) => {
    const trimmed = line.trim()
    if (!trimmed) return true
    if (TOOL_SCHEMA_RE.test(trimmed)) return false
    if (BOGUS_STEP_RE.test(trimmed)) return false
    if (PLAN_LINE_RE.test(trimmed)) return false
    if (META_REASONING_RE.test(trimmed)) return false
    if (META_HEADING_RE.test(trimmed)) return false
    if (META_INTRO_RE.test(trimmed)) return false
    if (THINK_ASIDE_RE.test(trimmed)) return false
    return true
  })
  // The old prompt forced a trailing "Next move" block. Cut it when it is an
  // add-on after the answer; keep it when the user asked for next steps only.
  const answerAt = filtered.findIndex((line) => line.trim())
  const nextAt = filtered.findIndex((line, index) => index > answerAt && FORCED_NEXT_RE.test(line.trim()))
  const kept = nextAt > answerAt ? filtered.slice(0, nextAt) : filtered
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
