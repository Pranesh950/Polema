import skillPack from './skills/marketingskills.json'

export type Skill = { key: string; slug: string; title: string; when: string; body: string }

type TaskHistory = { author: string; body: string }[]

const PACK = (skillPack as { skills: Record<string, { slug: string; title: string; when: string; body: string }> }).skills

const ORDER = ['video', 'email', 'seo', 'paid', 'social', 'content', 'brand', 'analytics', 'copy', 'cmo']

/**
 * One skill file per task kind. The single worker reads only the matching
 * skill(s), never the whole pack, so the prompt stays focused and small.
 */
const MATCHERS: Record<string, RegExp> = {
  video:
    /\b(videos?|clips?|reels?|short[- ]form|footage|storyboards?|b-?roll|cutdowns?|captions?|subtitles?|mp4|webm|render(?:ing|ed)?|animation|animated|motion graphics?|youtube shorts?|shorts|tiktok|explainer)\b/i,
  email: /\b(emails?|newsletters?|drip|nurture|welcome sequence|subject lines?|win[- ]back|email sequences?)\b/i,
  seo: /\b(seo|search engine|keywords?|backlinks?|rank(?:ing|s|ed)?|serp|google search|on[- ]page|technical audit|index(?:ing|ation)?|canonicals?|traffic drop)\b/i,
  paid: /\b(paid ads?|advertis(?:ing|ement|ements)|google ads|meta ads|facebook ads|linkedin ads|ppc|roas|cac|cpa|media buy|ad creatives?|campaign budget)\b/i,
  social: /\b(social(?: media)?|linkedin|instagram|twitter|facebook|threads?|carousels?|hashtags?|community|tiktoks?|caption|posting|posts?)\b/i,
  content: /\b(content (?:strategy|plan|calendar|engine)|blog|articles?|editorial|pillars?|topic clusters?|repurpos(?:e|ing)|content roadmap)\b/i,
  brand: /\b(brand (?:identity|voice|guidelines?|kit|system)|logos?|marketing images?|visual identity|style guide|graphics?|og image|banners?|mockups?|images?)\b/i,
  analytics: /\b(analytics|tracking|ga4|gtm|google tag manager|utms?|events? tracking|dashboards?|attribution|conversion rates?|funnels?|kpis?|measurement plan)\b/i,
  copy: /\b(copy|copywriting|headlines?|taglines?|landing pages?|homepage|hero|ctas?|call to action|rewrite|script|slogans?|value prop(?:osition)?|messaging|sales page|pricing page)\b/i,
  cmo: /\b(marketing (?:plan|strategy)|go[- ]to[- ]market|gtm|90[- ]day|positioning|channel mix|marketing budget|roadmap|launch plan|growth plan)\b/i,
}

/** Pick at most two relevant skills: role first, then the task, then recent context. */
export function selectSkillsForTask(
  task: string,
  options: { role?: string; history?: TaskHistory; limit?: number } = {},
): Skill[] {
  const limit = Math.max(1, Math.min(options.limit ?? 2, 3))
  const picked: string[] = []
  const add = (key: string) => {
    if (PACK[key] && !picked.includes(key) && picked.length < limit) picked.push(key)
  }
  const scan = (text: string) => {
    for (const key of ORDER) {
      if (MATCHERS[key]?.test(text)) add(key)
    }
  }

  const role = options.role && options.role !== 'cmo' && PACK[options.role] ? options.role : null
  if (role) add(role)

  // The current message decides first. Short follow-ups such as "Just guess"
  // fall back to the recent thread so the video, email or SEO skill stays loaded.
  scan(task)
  if (picked.length === 0) {
    const recent = (options.history ?? []).slice(-6).reverse()
    for (const entry of recent) {
      if (!entry.body?.trim()) continue
      scan(entry.body)
      if (picked.length > 0) break
    }
  }

  if (picked.length === 0) {
    add(options.role && PACK[options.role] ? options.role : 'cmo')
  }

  return picked.map((key) => ({ key, ...PACK[key] }))
}

/** Only the chosen skill file(s) are sent to the model. */
export function skillPrompt(skills: Skill[]): string {
  if (!skills.length) return ''
  const blocks = skills.map((skill) => `### ${skill.title} (${skill.slug})\n${skill.body}`).join('\n\n')
  return [
    '## Skill for this task',
    skills.length === 1
      ? 'Use this skill to do the work now. Do not mention the skill or its filename in the reply.'
      : 'Use these matching skills to do the work now. Do not mention the skills or their filenames in the reply.',
    blocks,
  ].join('\n\n')
}

export function skillBlockForTask(
  role: string | undefined,
  task: string,
  history: TaskHistory = [],
): string {
  return skillPrompt(selectSkillsForTask(task, { role, history }))
}
