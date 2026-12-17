import { ROLE_MAP } from './roles'

type Entry = {
  id: string
  roles: string[]
  topics: string[]
  answer: string
  channel?: string
}

const ENTRIES: Entry[] = [
  {
    id: 'start',
    roles: ['*'],
    topics: [
      'where do i start',
      'get started',
      'starting',
      'first 90',
      '90 day',
      'roadmap',
      'strategy',
      'stuck',
      'nothing is working',
      'priorit',
      'plan for',
    ],
    answer: `### Start with the wedge, not the channel

You do not need a full funnel in month one. You need one audience, one promise, one channel and one proof point.

**The six questions to answer this week**
- Who exactly are we for? A named segment, not "teams".
- What do they use today instead, and what does it cost them?
- What is the one thing we do better - in a sentence they would repeat back?
- Which single channel can reach 200 of those people this month?
- What page do they land on, and what is the one action there?
- What number tells us it worked in 30 days?

**Then the 90 days**
Weeks 1–2: positioning and one landing page. Weeks 3–6: ship the first channel and talk to 10 buyers. Weeks 7–10: double what works, cut what does not. Weeks 11–13: write the numbers down and set next quarter's target from them.

Pick the channel by where your buyers already are, not by what is trending. Ask me **positioning** or **ICP** and we will fill in the blanks above.`,
  },
  {
    id: 'positioning',
    roles: ['*'],
    topics: [
      'positioning',
      'value prop',
      'messaging',
      'differentiat',
      'category',
      'tagline',
      'how do we describe',
      'homepage headline',
      'brand message',
    ],
    answer: `### Fill in this sentence, then defend it

"For **{who}** who **{situation}**, **{company}** is the **{category}** that **{promise}** - unlike **{alternative}**, we **{proof}**."

Three tests it has to pass: a customer repeats it back without notes, the alternative is something they actually use today, and you can prove the promise this quarter.

**Message hierarchy** - one line for the site, three for the pitch, ten for the sales call. Same claim at every altitude. If the ten-line version contradicts the one-liner, the one-liner is wrong.

**Proof beats adjectives.** Replace "powerful, seamless, modern" with a number, a name or a demo. Buyers skim for evidence, not for enthusiasm.

**Anti-positioning.** Write down what you are *not*: "not a CRM, not a spreadsheet". It tells the buyer where to file you, which is most of the decision.

Send me your current hero headline and I will rewrite it against this frame.`,
  },
  {
    id: 'icp',
    roles: ['*'],
    topics: ['icp', 'ideal customer', 'audience', 'target market', 'persona', 'who should we', 'segment', 'buyer'],
    answer: `### An ICP you can actually go find

A persona is a story. An ICP is a list you can pull from a database.

- **Firmographics:** size, industry, geography, and the tool stack that tells you they are ready.
- **Trigger:** the event that makes them look this month - a funding round, a new hire, a launch, a broken process.
- **Pains:** the words they use, not the words you use.
- **Where they gather:** the three places worth showing up in.
- **Disqualifiers:** who you will say no to.

**Do this now:** write 10 company names and 10 job titles that match. If you cannot, the ICP is still too vague. Then interview five of them for 20 minutes with one question: "walk me through how you handle X today".

If fewer than three of the ten feel like a bullseye, narrow the segment until they do. A market of 2,000 that converts at 4% beats a market of 200,000 that converts at nothing.`,
  },
  {
    id: 'budget',
    roles: ['*'],
    topics: ['budget', 'how much should', 'spend', 'allocation', 'split', 'payroll', 'investment', 'money'],
    answer: `### Where the money goes early

Early on, spend time before money. Paid acquisition only makes the funnel you already have bigger - including its leaks.

**A sane first-quarter split** (adjust to the motion)
- 40% content and SEO: compounding, slow
- 30% lifecycle email: the cheapest revenue you own
- 20% paid: fast feedback, fast burn
- 10% brand and design: makes the other 90% work harder

**Rules that keep you solvent**
- One paid channel, one campaign goal, one conversion event per month. No exceptions.
- Set a CAC ceiling from your margin, never from a competitor's benchmark.
- Kill a test at 2x the ceiling with no improving trend.
- Keep a 10% slice for bets that will not pay back this quarter.

Bring me your monthly number and your margin and I will turn this into a line-by-line plan.`,
  },
  {
    id: 'metrics',
    roles: ['*'],
    topics: ['metric', 'kpi', 'measure', 'attribution', 'north star', 'report', 'dashboard', 'numbers', 'how do we know'],
    answer: `### One north star, five inputs, one weekly number

**North star:** the metric closest to revenue you can move weekly - qualified signups, booked demos, activated accounts. Not pageviews.

**Input metrics** (the levers): traffic by channel, conversion by step, activation rate, CAC by channel, payback period.

**One weekly number per owner.** Content owns published-and-indexed. Paid owns CAC. Email owns flow revenue. If nobody owns it, it will not move.

**On attribution:** last-click is wrong, but it is wrong consistently. Pick one model, freeze it for a quarter, and only compare like with like. Self-reported attribution ("how did you hear about us?") beats both early - one field, and it tells you the truth about awareness.

Set the dashboard up before you spend. Ask me about **tracking** for the event list.`,
    channel: 'ga4',
  },
  {
    id: 'launch',
    roles: ['*'],
    topics: ['launch', 'go to market', 'gtm', 'release', 'beta', 'waitlist', 'announce'],
    answer: `### A launch is a sequence, not a day

**T-14:** landing page live, one clear promise, email capture, five customer quotes. Nothing else on the page.
**T-7:** three warm channels - your list, your network, one community where the ICP already is. Seed the story before the ask.
**T-0:** one primary post, product live, a demo under 60 seconds, one CTA. Reply to every comment for six hours.
**T+1 to T+7:** the follow-ups - "how we built it", the customer story, the comparison page, the FAQ.
**T+14:** read the numbers: signup source, activation, time to first value. Fix the worst step before spending on top of it.

**Two things decide the launch:** whether the promise is specific enough to argue with, and whether the first 60 seconds of the product make sense without a demo. Everything else is logistics.`,
  },
  {
    id: 'pricing',
    roles: ['*'],
    topics: ['pricing', 'price', 'tier', 'packaging', 'monetiz', 'what should we charge'],
    answer: `### Price the value, not the cost

Anchor on the outcome: what does the buyer save or earn? Then price a fraction of it.

**Three tiers, one obvious choice.** A cheap entry tier that removes the reason to say no, a middle tier that is the one you want sold (most features, best margin), and a top tier that exists to make the middle look reasonable.

**Rules**
- Charge for the thing that scales with their success - seats, volume, usage - and give away what drives adoption.
- Keep the free tier generous but incomplete: it should end at the moment of value.
- Test one variable at a time: price, packaging, or trial length. Never all three.
- Grandfather early customers publicly. It buys you the right to raise prices later.

Tell me your current price and what the alternative costs the buyer, and I will model the middle tier.`,
  },
  {
    id: 'content-engine',
    roles: ['content'],
    topics: ['content', 'blog', 'article', 'pillar', 'cluster', 'editorial', 'calendar', 'newsletter', 'what should we write'],
    answer: `### Build the engine around one cluster, not a calendar of ideas

**Pick three pillars** - each one a question your buyer asks before they buy. Not "AI", but "how do I prove marketing ROI to my CFO".

**Each pillar gets:** one definitive guide (2,000+ words, the best page on the topic), six supporting posts that each answer one sub-question, and a template or comparison page that captures bottom-of-funnel intent.

**Cadence that survives a busy month:** one pillar guide per quarter, one supporting post a week, one newsletter every two weeks. Four good posts a month for a year beats twenty in one month.

**Every post needs a job:** rank for a query, answer a sales objection, or feed a sequence. If it has none, do not write it.

**Distribution is half the work.** Each post becomes a LinkedIn post, two short posts, one email section and a 45-second video script. Reuse the idea; never rewrite it from scratch.`,
  },
  {
    id: 'seo',
    roles: ['seo'],
    topics: ['seo', 'keyword', 'rank', 'search', 'google', 'technical', 'backlink', 'index', 'serp', 'organic'],
    answer: `### Keywords first, then pages, then links

**Map before you write.** For every page: one primary keyword, one intent (informational, comparison, transactional), one CTA. If two pages target the same query, merge them.

**The technical floor** - fix these before chasing content: one canonical host, sitemap submitted, robots not blocking CSS, no stray noindex, titles under 60 characters, one H1, internal links from your strongest pages, LCP under 2.5s on mobile.

**Internal links are the cheapest ranking factor you own.** Every new post gets three links from existing pages with descriptive anchors.

**Links:** five relevant links beat fifty directory links. Digital PR - a real data point, a free tool, a strong opinion - is the only scalable source.

**Track weekly:** impressions before clicks. Impressions rising with flat clicks means your titles are wrong, not your content.`,
    channel: 'gsc',
  },
  {
    id: 'paid',
    roles: ['paid'],
    topics: ['ads', 'paid', 'cac', 'roas', 'meta', 'facebook', 'google ads', 'creative', 'advertis', 'campaign', 'cpm', 'cpc'],
    answer: `### One channel, one goal, four creatives a week

**Structure:** one campaign, one conversion event, two ad sets maximum. Consolidate spend - splitting a small budget five ways teaches you nothing.

**Creative is the only real lever now.** Ship four new concepts a week: a problem/solution demo, a customer quote, a founder talking head, a static comparison. Judge on hook rate (3-second views / impressions) first, CPA second.

**Targets before launch:** CAC ceiling from margin, target CPA at 70% of it, minimum 50 conversions per ad set per week before you trust the number.

**The three killers:** a landing page that does not match the ad, a conversion event that fires on page load, and scaling a winner hard enough to reset the learning phase.

Give me your monthly budget and CAC ceiling and I will lay out the account and the first two weeks of tests.`,
    channel: 'meta-ads',
  },
  {
    id: 'email',
    roles: ['email'],
    topics: ['email', 'newsletter', 'welcome', 'sequence', 'flow', 'retention', 'churn', 'deliverab', 'subject line', 'list'],
    answer: `### Lifecycle before campaigns

**The four flows, in order of return:** welcome (5 emails, days 0–14), abandoned intent (2 emails, hours 1–24), onboarding/activation (3 emails tied to first value), winback (3 emails, days 30–90).

**Welcome jobs:** deliver the promise, teach the first win, show the proof, handle the top objection, make one clear offer. One job per email.

**Deliverability floor:** authenticated domain (SPF, DKIM, DMARC), no purchased lists, plain-text-ish design, one CTA, a real reply-to. Send from a person, not "noreply".

**Write subject lines in pairs.** Six words max, no clickbait, one variable at a time. Open rate is vanity - click-to-open and revenue per recipient are the real numbers.

**Segment on behaviour, not demographics:** opened 3+, clicked never, active in the last 7 days. Three segments will beat ten.`,
    channel: 'mailchimp',
  },
  {
    id: 'social',
    roles: ['social'],
    topics: ['social', 'linkedin', 'twitter', 'tiktok', 'short video', 'post on', 'hook', 'cadence', 'follower', 'viral'],
    answer: `### Pick one platform, post like a person

**Choose by buyer, not by fashion.** B2B: LinkedIn plus one short-video platform. Consumer: short video plus the community where your buyers already argue.

**Cadence you can keep:** three posts a week on one platform beats seven across four. Batch on Monday, schedule, reply daily.

**Hooks do the work.** The first line is the whole post: a specific number, a contrarian claim, or a before/after. No "excited to announce". Then one idea, short lines, one takeaway, one question at the end.

**Formats that travel:** the teardown (what this company does and why), the build log (what we shipped and what broke), the number post (one chart, one lesson), the objection post (what buyers say and the answer).

**Community is the channel:** twenty thoughtful replies a week in the places your buyers hang out will beat twenty posts. Reply before you post.`,
  },
  {
    id: 'brand',
    roles: ['brand'],
    topics: ['brand', 'logo', 'visual', 'identity', 'color', 'type', 'font', 'voice', 'design system', 'look'],
    answer: `### Brand is a set of decisions, not a logo

**Four decisions:** the one idea you stand for, the palette, the type pairing, the voice. Everything else is execution.

**Palette:** one ink (near-black), one paper, one accent, two neutrals. Contrast checked at 4.5:1. If everything is a gradient, nothing is emphasised.

**Type:** one display face for headlines only, one workhorse for body. Two weights maximum. Line length 60–75 characters.

**Voice:** write three "say this, not that" pairs. "We ship in a week" not "we leverage agile methodologies". Pick a posture - the expert, the friend, the challenger - and never switch mid-page.

**Logo rules:** minimum size, clear space, one-colour version, and what never to do. A logo is fine once; the system is what makes a company look expensive.

Send me your site and I will tell you which of the four is weakest.`,
  },
  {
    id: 'analytics',
    roles: ['analytics'],
    topics: ['analytics', 'tracking', 'event', 'funnel', 'utm', 'pixel', 'instrument', 'tag', 'conversion'],
    answer: `### Instrument the funnel, not the page

**Five events, no more:** visit (source, landing page), signup, activation (the first real value moment), key action (the thing you charge for), churn. Everything else is noise until these work.

**Naming:** \`object_action\` in snake_case - \`signup_completed\`, \`project_created\`. One place to look up definitions, or nobody will trust the numbers.

**UTM discipline:** \`utm_source\` = platform, \`utm_medium\` = channel type, \`utm_campaign\` = the specific push. Lowercase, no spaces, one spreadsheet of record.

**Dashboard on one screen:** six tiles - traffic by channel, conversion by step, activation rate, CAC by channel, revenue by source, payback. If it needs scrolling, nobody reads it.

**Weekly ritual:** one number moved, one hypothesis, one test queued. A report without a decision is a newsletter.`,
    channel: 'ga4',
  },
  {
    id: 'copy',
    roles: ['copy'],
    topics: ['copy', 'headline', 'landing page', 'cta', 'subject line', 'rewrite', 'hero', 'words', 'write this'],
    answer: `### Write the promise, then the proof

**Hero formula:** the outcome, named for the reader, without the painful alternative they use today. Under twelve words. Then a subhead that says how, in one line.

**Landing page order:** promise → three concrete benefits (each with a number or a name) → proof (logos, quotes, a screenshot) → the objection you hear most → one CTA repeated.

**Headline drills:** replace adjectives with numbers, features with outcomes, "we" with "you". Cut every sentence that survives without changing the meaning.

**CTAs:** say what happens next - "Start your 14-day trial", not "Submit". One action per page.

**Subject lines:** six words, specific, lowercase often wins. Write ten, send the best two to 10% of the list first.

Paste your current hero and I will return three rewrites with the reasoning.`,
  },
  {
    id: 'outreach',
    roles: ['cmo', 'content', 'copy', 'email'],
    topics: ['outreach', 'cold email', 'prospect', 'lead gen', 'sales pipeline', 'outbound', 'sdr'],
    answer: `### Outbound is research at scale

**The formula:** one specific observation about them, one line on why it matters, one proof you have solved it, one tiny ask.

**Rules:** under 90 words, no attachments, no "hope you're well", one CTA ("worth a 15-minute look?"), and a follow-up that adds something new instead of "just bumping this".

**Volume reality:** a good cold sequence gets 3–8% reply. One hundred well-researched emails beat a thousand scraped ones - and do not burn your domain learning that. Warm up the domain, cap at 30–40 sends a day.

**Personalisation that is not creepy:** their job posting, their launch, a public number. Not their homepage tagline.`,
  },
  {
    id: 'retention',
    roles: ['*'],
    topics: ['retention', 'churn', 'ltv', 'loyalty', 'cancel', 'renew', 'expansion', 'upsell'],
    answer: `### Retention is a product problem marketing can see

**Get the first win faster.** Time-to-first-value is the strongest predictor of retention you can move this month.

**Three signals to watch:** activation within 7 days, weekly active use in weeks 2–4, and the number of features used in month one. Predict churn from behaviour, not from NPS.

**Playbook:** day 3 without activation → nudge with the exact next step. Day 14 low usage → human check-in. Day 30 before renewal → an outcome summary, not a discount. Cancel flow → ask why, offer a pause, log the reason.

**Expansion beats acquisition:** an upsell to an active user costs a fraction of a new logo. Price the next tier against the value they already see.`,
  },
]

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'have', 'from', 'what', 'when', 'how', 'does', 'should',
  'would', 'could', 'our', 'are', 'you', 'your', 'can', 'not', 'but', 'about', 'into', 'need', 'want',
  'help', 'make', 'get', 'got', 'now', 'then', 'them', 'they', 'one', 'all', 'any', 'some', 'more',
  'less', 'just', 'like', 'very', 'really', 'please', 'thanks', 'hi', 'hey', 'hello',
])

export function normalise(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9@$'. ]/g, ' ').replace(/\s+/g, ' ').trim()} `
}

/** Clear specialist asks, checked before the general topic scoring. */
const ROLE_HINTS: Array<[RegExp, string]> = [
  [/\b(video|clip|footage|reel|short-form|short form|cutdown|cut down|captions?|b-roll|broll|video editor|edit (this|the|a|my|our) (clip|video|footage|reel))\b/, 'video'],
  [/\b(tweets?|twitter|linkedin|instagram|tiktok|social|hooks?)\b/, 'social'],
  [/\b(seo|keywords?|rankings?|serp|backlinks?|search console)\b/, 'seo'],
  [/\b(ads?|paid|cac|roas|cpm|cpc|meta ads|google ads)\b/, 'paid'],
  [/\b(emails?|newsletter|subject lines?|lifecycle|welcome flow|winback)\b/, 'email'],
  [/\b(blog|articles?|editorial|content calendar|pillar)\b/, 'content'],
  [/\b(brand|logo|palette|typeface|visual identity)\b/, 'brand'],
  [/\b(analytics|dashboards?|tracking|attribution)\b/, 'analytics'],
  [/\b(copy|headlines?|cta|tagline|rewrite)\b/, 'copy'],
]

/**
 * The specialist a CMO request should hand off to, if any. Used to animate a call
 * and a walk-in, and to produce that desk's first playbook.
 */
export function suggestedRole(message: string): string | null {
  const haystack = normalise(message)

  for (const [pattern, roleSlug] of ROLE_HINTS) {
    if (pattern.test(haystack)) return roleSlug
  }

  let best: { role: string; score: number } | null = null
  for (const entry of ENTRIES) {
    for (const roleSlug of entry.roles) {
      if (roleSlug === '*' || roleSlug === 'cmo') continue
      let score = 0
      for (const topic of entry.topics) {
        if (haystack.includes(` ${topic.toLowerCase()}`)) score += 3 + topic.split(' ').length
      }
      if (score >= 6 && (!best || score > best.score)) best = { role: roleSlug, score }
    }
  }

  return best?.role ?? null
}

type ReplyInput = {
  roleSlug: string
  message: string
  company: string
}

export function reply({ roleSlug, message, company }: ReplyInput): string {
  const role = ROLE_MAP[roleSlug]
  const haystack = normalise(message)
  const words = haystack.split(' ').filter((w) => w.length > 2 && !STOP_WORDS.has(w))

  let best: Entry | null = null
  let bestScore = 0

  for (const entry of ENTRIES) {
    let score = 0
    if (entry.roles.includes(roleSlug)) score += 3
    else if (entry.roles.includes('*')) score += 1
    else continue

    for (const topic of entry.topics) {
      const needle = ` ${topic.toLowerCase()}`
      if (haystack.includes(needle)) {
        score += 3 + topic.split(' ').length
      }
    }
    if (score > bestScore) {
      bestScore = score
      best = entry
    }
  }

  if (!best || bestScore < 6) {
    return fallback(roleSlug, message, company, words)
  }

  return best.answer.replaceAll('{company}', company)
}

function fallback(roleSlug: string, message: string, company: string, words: string[]): string {
  const role = ROLE_MAP[roleSlug]
  const focus = role ? role.focus : []
  const topics = words.slice(0, 4).join(', ')

  if (words.length === 0) {
    return `I am here. Tell me what you are working on at ${company} and I will get specific - or pull a playbook from the list and I will produce the document.

The areas I am strongest on: ${focus.join(', ')}.`
  }

  return `### Let me be concrete

I do not have a rehearsed answer on ${topics || 'that'} yet, so here is how I would actually approach it:

1. **Name the outcome.** What changes for ${company} in 90 days if this works? One sentence, one number.
2. **Name the constraint.** Budget, time, team or proof - pick the tightest one and design around it.
3. **Pick the smallest test.** Something you can ship this week and read next week.
4. **Write the kill criteria** before you start, not after.

My strongest ground is ${focus.join(', ')}. Ask me about one of those, or generate a playbook on the right and I will produce the document.`
}

const INTROS: Record<string, (company: string) => string> = {
  cmo: (company: string) =>
    `I am the CMO at ${company}. Before we spend anything, we answer four questions: who this is for, what we promise, where we reach them, and what number proves it worked.\n\nI would start with one audience, one promise, one channel. Ask me **positioning**, **ICP**, **budget** or **metrics** - or pull the 90-day plan and we will put dates on it.`,
  content: (company: string) =>
    `Content Strategist, on the desk. My job is the engine, not the blog: three pillars, one cluster each, and a cadence ${company} can keep in a busy month.\n\nAsk me **content**, **calendar** or **what should we write**, or pull the content engine blueprint.`,
  seo: (company: string) =>
    `SEO Lead. I do keywords first, then pages, then links - in that order, because the other order wastes a quarter.\n\nAsk me about **keywords**, **technical** issues or **ranking** problems, or pull the keyword map and we will assign intent to pages.`,
  paid: (company: string) =>
    `Paid Media Buyer. One channel, one conversion event, four new creatives a week. Small budgets split five ways teach nothing.\n\nAsk me about **CAC**, **creative** or **structure**, or pull the paid plan with your ceiling filled in.`,
  email: (company: string) =>
    `Email Marketer. Lifecycle before campaigns: welcome, abandoned intent, activation, winback - in that order of return.\n\nAsk me about **flows**, **deliverability** or **subject lines**, or pull the welcome flow and we will give each email one job.`,
  social: (company: string) =>
    `Social Manager. One platform, three posts a week, hooks that do the work. Twenty good replies beat twenty posts.\n\nAsk me about **LinkedIn**, **hooks** or **cadence**, or pull the two-week posting grid.`,
  brand: (company: string) =>
    `Brand Designer. Four decisions make ${company} look expensive: the one idea, the palette, the type, the voice.\n\nAsk me about **palette**, **type** or **voice**, or pull the brand basics document.`,
  analytics: (company: string) =>
    `Analytics Lead. Five events, six dashboard tiles, one weekly decision. A report without a decision is a newsletter.\n\nAsk me about **tracking**, **attribution** or **dashboards**, or pull the measurement plan.`,
  copy: (company: string) =>
    `Copywriter. Promise, then proof. I will cut every sentence that survives without changing the meaning.\n\nPaste your hero headline and I will return three rewrites - or pull the landing page copy.`,
}

export function intro(roleSlug: string, company: string): string {
  const builder = INTROS[roleSlug]
  if (builder) return builder(company)
  return `I am on the desk at ${company}. Tell me what you are working on.`
}
