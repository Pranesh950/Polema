import { stripEmDashes } from './style'

export type Doc = {
  id: string
  title: string
  kind: string
  body: string
}

type Context = {
  company: string
  agentName: string
}

const head = (ctx: Context, kind: string) =>
  `# ${kind}\n\n_Prepared for **${ctx.company}** by ${ctx.agentName}._\n`

export const DOC_BUILDERS: Record<string, (ctx: Context) => string> = {
  'gtm-90': (ctx) =>
    `${head(ctx, '90-day go-to-market plan')}
### The bet
One audience, one promise, one channel for the quarter. Everything below is designed to be finished by two people.

### Weeks 1–2 · decide
- Write the positioning sentence and read it to five customers.
- Pick the single channel: where the ICP already is.
- Ship one landing page with one CTA. No nav, no blog.
- Set the weekly number: qualified signups or demos.

### Weeks 3–6 · ship and listen
- 10 buyer conversations booked from outbound plus the community.
- Two pieces of content that answer the top objection.
- Welcome email flow live (5 emails).
- Week 6: read conversion by step, fix the worst one.

### Weeks 7–10 · double down
- Increase spend only on the channel with the best cost per qualified signup.
- Kill anything under 1% conversion.
- Publish the comparison page and the pricing page.

### Weeks 11–13 · lock the playbook
- Write down what worked as a checklist someone else could run.
- Set next quarter's target from this quarter's actuals.
- Add the next specialist when a bottleneck shows: ${ctx.company}'s numbers decide which.

### The numbers
| Week | Metric | Target |
| --- | --- | --- |
| 2 | Landing page conversion | 3% |
| 6 | Qualified signups | 20 |
| 10 | CAC | under ceiling |
| 13 | Payback | under 6 months |
`,

  'positioning-doc': (ctx) =>
    `${head(ctx, 'Positioning one-pager')}
### The sentence
Our buyer is the team that already sells and is tired of guessing what works. Their alternatives are a spreadsheet, an agency, or nothing at all. ${ctx.company} is the straight answer to "what is working", and the proof is that the number and the next move arrive together.

Write your own version in that shape - buyer, alternative, promise, proof - and cut any clause you cannot demonstrate this quarter.

### Category
We are not a better version of an old category. We are the first place the whole team looks for the answer, so the frame the buyer already has stays the same and one thing changes: nobody assembles the number by hand.

### The alternative
| They use today | What it costs them | Our answer |
| --- | --- | --- |
| Spreadsheets | 6 hours a week | One dashboard |
| An agency | $8k a month | In-house, in a week |
| Nothing | Missed revenue | A repeatable process |

### Promise and proof
- **The promise:** one outcome, measurable in 90 days.
- **The proof:** a number, a named customer, or a demo. Not an adjective.

### What we are not
Not a CRM. Not a design tool. Not for enterprises with a procurement cycle over 6 months.

### Message hierarchy
1. **One line:** the sentence above.
2. **Three lines:** promise, how it works, proof.
3. **Ten lines:** the pitch, objections included.
`,

  'content-engine': (ctx) =>
    `${head(ctx, 'Content engine blueprint')}
### Three pillars
Each pillar is a question ${ctx.company}'s buyer asks before they buy:
1. How do I make the case for this internally?
2. How do I compare my options without a demo?
3. How do I get value in the first week?

### The cluster per pillar
- One definitive guide (2,000+ words, the best page on the topic).
- Six supporting posts, each answering one sub-question.
- One template or comparison page for bottom-of-funnel intent.

### Cadence
| Week | Ship | Job |
| --- | --- | --- |
| 1 | Pillar guide | Rank + sales asset |
| 2 | Supporting post | Long-tail query |
| 3 | Supporting post | Objection |
| 4 | Newsletter | Distribution |

### Brief template
- Query and intent
- The one-sentence answer (first 40 words)
- Three sections, one idea each
- Proof: a number, a screenshot, a customer
- One CTA, matched to intent

### Distribution
Every post becomes one LinkedIn post, two short posts, one email section, one 45-second video script. Reuse the idea, never rewrite it from scratch.
`,

  'editorial-calendar': (ctx) =>
    `${head(ctx, '4-week editorial calendar')}
| Week | Slot | Format | Working title | CTA |
| --- | --- | --- | --- | --- |
| 1 | Mon | Pillar guide | How ${ctx.company}'s buyers build the internal case | Demo |
| 1 | Thu | Short post | The 6-hour spreadsheet problem | Newsletter |
| 2 | Mon | Comparison | Us vs the agency route | Pricing |
| 2 | Thu | Customer story | 90 days, one channel, one number | Trial |
| 3 | Mon | Supporting post | The objection we hear most | Guide |
| 3 | Thu | Template | The one-page marketing plan | Email capture |
| 4 | Mon | Teardown | What a competitor's homepage gets wrong | Newsletter |
| 4 | Thu | Founder post | What we cut from the roadmap | Reply |

### Rules for the month
- One pillar guide. It gets the most hours.
- Two pieces can be repurposed from customer calls.
- If a slot slips, cut it. Do not move it and double up next week.
`,

  'keyword-map': (ctx) =>
    `${head(ctx, 'Keyword map')}
| Intent | Page | Primary keyword | Support | Notes |
| --- | --- | --- | --- | --- |
| Informational | /guides/marketing-plan | marketing plan template | plan for startup, 90 day plan | Pillar, link hub |
| Comparison | /compare/agency-vs-in-house | agency vs in-house marketing | cost of marketing agency | Bottom funnel |
| Transactional | /pricing | ${ctx.company.toLowerCase()} pricing | plans and pricing | One intent only |
| Brand | / | ${ctx.company.toLowerCase()} | - | Homepage owns it |
| Tool | /tools/cac-calculator | cac calculator | customer acquisition cost calculator | Link magnet |

### Rules
- One page, one primary keyword. Merge pages that compete.
- Every new page gets three internal links from the strongest existing pages.
- Track impressions weekly: rising impressions with flat clicks means the title is wrong.

### Technical floor (do these first)
Canonical host, sitemap submitted, robots not blocking CSS, no stray noindex, title under 60 characters, one H1, LCP under 2.5s on mobile.
`,

  'technical-audit': (ctx) =>
    `${head(ctx, 'Technical SEO audit')}
### Crawl and index
- [ ] One canonical host, everything else 301s.
- [ ] Sitemap submitted; only indexable URLs.
- [ ] robots.txt not blocking CSS, JS, or key templates.
- [ ] No noindex left over from staging.
- [ ] Pagination and filters use canonicals, not duplicates.

### On-page
- [ ] Title under 60 characters, includes the query.
- [ ] One H1, matching the intent of the query.
- [ ] Internal links with descriptive anchors from the top pages.
- [ ] Images have alt text and explicit dimensions.

### Speed
- [ ] LCP under 2.5s on mobile.
- [ ] No layout shift from late-loading fonts or images.
- [ ] Third-party scripts deferred.

### Measurement
- [ ] Search Console verified for every subdomain.
- [ ] Weekly review of queries, not just clicks.
- [ ] Log every change with a date, so you can see what moved.
`,

  'paid-plan': (ctx) =>
    `${head(ctx, 'Paid acquisition plan')}
### Account structure
- One campaign, one conversion event, two ad sets maximum.
- Consolidate: a small budget split five ways learns nothing.
- Landing page per promise, not per ad.

### Budget for the month
| Line | Share | Notes |
| --- | --- | --- |
| Prospecting | 70% | cold audiences, broad |
| Retargeting | 20% | site visitors, 30 days |
| Testing | 10% | new concepts only |

### Creative testing
Ship four concepts a week and judge on hook rate first:
1. Problem/solution demo (screen recording, 15s).
2. Customer quote over product footage.
3. Founder talking head, one claim.
4. Static comparison: us vs the alternative.

### Targets
- CAC ceiling: set from margin, not from a benchmark.
- Target CPA: 70% of the ceiling.
- Minimum 50 conversions per ad set per week before trusting the number.

### Kill rules
Pause at 2x the CPA ceiling with no improving trend over 5 days. Restart only with a new concept, not a new budget.
`,

  'creative-brief': (ctx) =>
    `${head(ctx, 'Ad creative brief')}
### The one thing
${ctx.company} saves the buyer the six hours a week they spend assembling the same report. Show the hours, not the dashboard.

### Five concepts
1. **The 6-hour Friday** - a screen recording of the spreadsheet, then the one-click version. Hook: "This took 6 hours last week."
2. **The question your CFO asks** - founder to camera: "What did marketing do last month?" Answer on screen in 8 seconds.
3. **Before/after split** - left, a messy sheet; right, one clean number. No voiceover, captions only.
4. **Customer quote card** - one sentence, one logo, one number. Static.
5. **The teardown** - "We audited 10 marketing dashboards. 9 were missing this."

### Format kit
9:16 for short video, 1:1 for feed, 4:5 for LinkedIn. Captions burned in. First frame readable with sound off.

### Do not
No stock footage of handshakes. No "game-changing". No unreadable five-line headline in the first frame.
`,

  'welcome-flow': (ctx) =>
    `${head(ctx, 'Welcome flow (5 emails)')}
### Job per email
| # | Send | Job | CTA |
| --- | --- | --- | --- |
| 1 | Day 0 | Deliver the promise, one link | Open the product |
| 2 | Day 1 | Teach the first win, 3 steps | Finish setup |
| 3 | Day 3 | Proof: a customer with a number | Read the story |
| 4 | Day 5 | Handle the top objection | See pricing |
| 5 | Day 9 | The offer, with a deadline | Start trial |

### Copy rules
- One CTA per email. Write like a person, from a person.
- Subject line: 6 words, specific, no emoji unless the brand is playful.
- Plain-text-ish design; images optional.

### Deliverability floor
- SPF, DKIM, DMARC on the sending domain.
- No purchased lists. Real reply-to. One-click unsubscribe.
- Cap at 2 sends a week to any one person.

### Metrics to watch
Click-to-open rate per email, revenue per recipient, and unsubscribe rate above 0.5% (that email's copy is wrong).
`,

  'newsletter-spec': (ctx) =>
    `${head(ctx, 'Newsletter spec')}
### Format
- **Cadence:** every second Tuesday, 600–800 words.
- **Structure:** one idea, one example, one thing to try this week.
- **Voice:** a person writing to a colleague. No "we're thrilled".

### Sections
1. The idea (3 paragraphs, one claim).
2. The example (a number or a teardown).
3. The move (one task, 15 minutes).
4. One link out.

### Growth
- Every post on every channel ends with the same one-line invite.
- A dedicated landing page with the last three issues.
- Referral ask in every fourth issue only.

### Metrics
Open rate is a vanity metric. Track click-to-open, replies, and subscribers who convert within 30 days.
`,

  'social-cadence': (ctx) =>
    `${head(ctx, 'Social cadence & hooks')}
### Platform pick
One primary platform. B2B: LinkedIn. Consumer: short video plus one community.

### Two-week grid
| Day | Format | Hook |
| --- | --- | --- |
| Mon | Teardown | "We audited 10 homepages. This is what 9 got wrong." |
| Wed | Build log | "We shipped X. It broke Y. Here's the fix." |
| Fri | Number post | "One chart explains our whole quarter." |
| Mon | Objection | "'We already have an agency' - here's the real answer." |
| Wed | Customer | "90 days, one channel, this number." |
| Fri | Opinion | "Most marketing calendars are a to-do list with a logo." |

### Hooks
First line is the post: a specific number, a contrarian claim, or a before/after. Never "excited to announce".

### Rules
- Reply 20 times for every post, in the places your buyers already are.
- Batch on Monday. Schedule. Reply daily.
- One CTA per post, and only in the last line.
`,

  'launch-thread': (ctx) =>
    `${head(ctx, 'Launch post pack')}
### The launch thread
1. **The problem, in the buyer's words.** One sentence, no product.
2. **What we built** and the one thing it does.
3. **The demo**, 30 seconds, sound off readable.
4. **The proof:** a number from a design partner.
5. **The ask:** one link, one action, one deadline.

### Three follow-ups
- **Day 1:** the "how it works" post. One screenshot per step.
- **Day 3:** the customer story. One quote, one number.
- **Day 7:** the teardown of the old way. This is the post that keeps working.

### Rules
- Reply to every comment for the first six hours. That window decides reach.
- No engagement-bait polls in the launch week.
- One CTA in the whole thread.
`,

  'brand-basics': (ctx) =>
    `${head(ctx, 'Brand basics')}
### The one idea
${ctx.company} stands for one claim the team can repeat without notes - the thing you would be glad to be known for in three years. Write that claim down once, then make every headline, email and screen a version of it.

### Palette
| Role | Hex | Use |
| --- | --- | --- |
| Ink | #14121f | Text, borders |
| Paper | #f5ead6 | Backgrounds |
| Accent | #ffcb4f | One thing per screen |
| Neutral | #3d4066 | Secondary surfaces |
| Muted | #9d9abd | Captions |

One accent per screen. If everything is a gradient, nothing is emphasised. Check contrast at 4.5:1.

### Type
One display face for headlines, one workhorse for body. Two weights maximum. Line length 60–75 characters.

### Logo rules
Minimum size, clear space, one-colour version, and three things never to do (stretch, recolour, add effects).

### Voice
Three "say this, not that" pairs:
- "We ship in a week" - not "we leverage agile methodologies".
- "It costs $40 a seat" - not "flexible pricing for every team".
- "This is what broke" - not "we encountered an edge case".
`,

  'voice-guide': (ctx) =>
    `${head(ctx, 'Voice & tone guide')}
### The posture
${ctx.company} talks like **[the expert / the friend / the challenger]**. Pick one and never switch mid-page.

### Say this, not that
| Say | Not |
| --- | --- |
| We ship in a week | We leverage agile methodologies |
| It costs $40 a seat | Flexible pricing for every team |
| Here's what broke | We encountered an edge case |
| Ask your CFO this | Align stakeholders on value |
| 6 hours a week | Significant time savings |

### By context
- **Landing page:** plain, specific, slightly dry. Numbers over adjectives.
- **Email:** a person writing to a colleague. One idea, one ask.
- **Error states:** own it, say what to do next, no jokes when money is involved.
- **Social:** the same voice, more opinions.

### Mechanics
Sentence case everywhere. Serial comma. No exclamation marks in product copy. Numbers as digits from 1.
`,

  'measurement-plan': (ctx) =>
    `${head(ctx, 'Measurement plan')}
### Five events
| Event | When | Properties |
| --- | --- | --- |
| visit | every page load | source, medium, campaign, landing page |
| signup_completed | account created | plan, method, source |
| activation_completed | first real value moment | time since signup, path |
| key_action | the thing you charge for | plan, value |
| subscription_canceled | churn | tenure, reason |

### Definitions
One page, owned by ${ctx.company}, where every metric is defined in a sentence. Naming: \`object_action\` in snake_case. If a number appears in two reports with different definitions, nobody will trust either.

### Dashboards
One screen, six tiles: traffic by channel, conversion by step, activation rate, CAC by channel, revenue by source, payback period.

### Weekly ritual
One number moved, one hypothesis, one test queued. A report without a decision is a newsletter.
`,

  'weekly-report': (ctx) =>
    `${head(ctx, 'Weekly marketing report')}
### The six numbers
| Metric | This week | Last week | Note |
| --- | --- | --- | --- |
| Qualified signups | Pull from the CRM | Compare to the same weekday last week | The only number the team is judged on |
| Traffic by channel | Top two sources only | Same two sources | Name the source that moved |
| Conversion by step | Worst step in the funnel | Same step | One step, one owner |
| CAC (blended) | Spend divided by qualified signups | Same method | Say if a channel is still learning |
| Flow revenue | Email and lifecycle only | Same flows | Exclude one-off launches |
| Payback (months) | CAC divided by monthly gross margin | Same method | Flag anything over the ceiling |

### Three notes, one screen
1. **What moved** and the most likely cause.
2. **What we are unsure about** (data caveat, small sample).
3. **What we are doing next week** - one test, one owner.

### Rules for ${ctx.company}
- Same numbers, same order, every week. Change the table only quarterly.
- No metric without an owner.
- If a number cannot be trusted, say so in the note instead of hiding it.
`,

  'landing-copy': (ctx) =>
    `${head(ctx, 'Landing page copy')}
### Hero
**Headline:** The marketing report your CFO actually reads.
**Subhead:** ${ctx.company} pulls channel numbers into one screen, so the Monday meeting stops being a spreadsheet debate.
**CTA:** Start a 14-day trial

### Three benefits (each with proof)
1. **One screen, six numbers.** No dashboard build, no spreadsheet export.
2. **Numbers you can defend.** Every metric has a definition and an owner.
3. **Your first report today.** Connect two sources and it fills itself.

### Proof block
- Two customer quotes with a number each.
- Three logos, greyscale, one row.
- A screenshot of the real product, not an illustration.

### The objection we hear most
"We already have a spreadsheet." Answer: keep it for a week, run both, and cancel whichever is slower.

### Close
One CTA, repeated. No newsletter box in the footer fighting with it.
`,

  'email-copy': (ctx) =>
    `${head(ctx, 'Email + subject line pack')}
### The email
**Subject:** your Monday report is ready
**Preview:** six numbers, one screen, 30 seconds.

Hi there,

Last week you spent Friday assembling numbers. This week they are already in one place.

Here is what ${ctx.company} pulled together for you:
- Spend by channel
- Cost per qualified signup
- The one channel that got cheaper

**[Open this week's report →]**

If a number looks wrong, reply and tell me. I read every one.

 -  ${ctx.agentName}, ${ctx.company}

### Ten subject lines
1. your Monday report is ready
2. 6 hours back, every Friday
3. the number your CFO will ask about
4. spend went down, signups went up
5. one screen, six numbers
6. what your spreadsheet is hiding
7. this channel got 40% cheaper
8. the report nobody argues with
9. Friday, but in 30 seconds
10. your numbers, without the export

Test two against a 10% sample. Six words or fewer, lowercase often wins.
`,
  'edit-plan': (ctx) =>
    `${head(ctx, 'Edit plan')}
### The shape
| Slot | Share of runtime | Job |
| --- | --- | --- |
| Hook | First 3 seconds | Movement, a face or the product working. No logo, no title card. |
| Problem | 3–8 seconds | Name the cost in one sentence a buyer would repeat. |
| Proof | 8–70% | Demo or result. Cut on movement, not on coverage. |
| Outcome | 70–90% | The change: before and after, or the number. |
| Ask | Last 10% | One line, one action, held long enough to read. |

### Three hooks to test
1. The cost, stated plainly.
2. The contrarian line a buyer already believes.
3. The result first, then how ${ctx.company} got there.

### Cuts
- Cut on movement or on a beat; if a cut lands on neither, move it.
- Remove every pause, filler and repeated sentence. Keep one room-tone bed under the dialogue.
- Hold the last frame for half a second so players do not clip the CTA.

### Captions
Two lines, about six words a line, timed to the spoken word. Burn them in for social, ship an SRT everywhere else.

### Sound
- Cut the room tone first, then lay music under speech at -18 dB.
- Hard-cut the music on the final frame. Fades read as an ad.
- Land every cut on a beat or on movement.

### Aspect ratio and export
- Deliver a 16:9 master at 1920x1080 and a 9:16 cutdown at 1080x1920.
- Keep captions inside the safe area on the smallest phone.
- Check the first frame is not black and the last frame holds for half a second.

### Deliverables
A 16:9 master, a 9:16 cutdown and a 15-second cut, all opening on the same first frame. One thumbnail still, exported from the hook.
`,

  'cutdown-pack': (ctx) =>
    `${head(ctx, 'Short-form cutdown pack')}
### Cut A · 30 seconds
- **0–3s:** the strongest frame in the file, motion first.
- **3–10s:** the problem in one sentence over the working shot.
- **10–24s:** the demo, cut tight, no narration over a static screen.
- **24–30s:** the result and one line from ${ctx.company}.

### Cut B · 15 seconds
- **0–3s:** the same first frame, so the two cuts feel like one campaign.
- **3–11s:** one proof point, captioned.
- **11–15s:** the ask.

### Cut C · 6 seconds
- No dialogue. One number, one caption, one action.
- Built to loop: the last frame matches the first.

### Cut D · silent
- Every claim as a caption. This is the version most people actually watch.

### Export notes
Same first frame across all four. Name each file with the cut length and aspect. Deliver a still from the hook as the thumbnail for every cut.
`,
}

export function buildPlaybook(id: string, ctx: Context): Doc | null {
  const builder = DOC_BUILDERS[id]
  if (!builder) return null
  return { id, title: '', kind: id, body: stripEmDashes(builder(ctx)) }
}
