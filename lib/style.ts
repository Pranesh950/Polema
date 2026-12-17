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
