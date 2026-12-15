# What the agent system can do today

Checked against the code on 2026-12-11. Every claim names a file or a function.
Status words: **real** (it runs), **stub** (it looks done but does nothing), **missing**.

## 1. Agents

- One account gets 10 seats: 1 CMO and 9 specialists (content, seo, paid, email, social, brand, analytics, video, copy). This is the `ROLES` array in `lib/roles.ts`. It is not "Rex plus ten": Rex is one possible CMO name from `pickName` in the same file.
- Seats are created at signup (`signup` case, `app/api/action/route.ts`) and any missing seat is added on the next visit by `ensureRoster` in `lib/roster.ts`.
- **A reply picks an agent this way:** the composer always sends to the CMO. `send()` in `app/office/Office.tsx` uses `cmo.id`; the `chat` case in `app/api/action/route.ts` accepts any owned `agentId`, but no UI sends a specialist one. A specialist opens as a card (`openAgent`) and shows only its latest document and message.
- With a model key, the CMO answers through `aiChat` (`lib/ai.ts`), or through the nanobot gateway when it is configured (`nanobotChat`, `lib/nanobot.ts`). The CMO can call `delegate_to_specialist`, which runs a second agent to write one document (`cmoReply`, `lib/ai.ts`). Specialists have no delegation tool.
- With no model key, the reply is a keyword-matched house answer (`reply`, `lib/knowledge.ts`), and `suggestedRole` may attach a fixed playbook document (`buildPlaybook`, `lib/playbooks.ts`). This is a stub, not reasoning.
- **Who can act alone:** nobody. Each agent runs inside one HTTP request, started by a user action. There is no agent loop that starts work on its own (see 3). The hero chat on the landing page is a fixed string (`REPLY`, `components/VeraChat.tsx`).
- The `pause` flag (`app/api/action/route.ts`, `pause` case) changes the sprite pose only. A paused agent still accepts a chat request.

## 2. Tools

| Ability | Status | Where |
| --- | --- | --- |
| Read a file | missing | No tool reads file bytes. `video-brief` reads only name, length and dimensions (`app/api/action/route.ts`; `buildEditBrief`, `lib/video.ts`). |
| Write a file | partial | The agent writes rows to `documents` (title, kind, body). No bytes, no edit, no delete: insert only in `app/api/action/route.ts`. |
| Search the web | real, needs a key | `webSearch` and `toolStatus` in `lib/web.ts`. Needs `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY` or `SERPER_API_KEY`; absent with no key. |
| Fetch one page | real, on by default | `fetchPage`, `lib/web.ts`. Public http(s) only, 12 s timeout, 12k characters. |
| Browse, click, type | real, needs a browser | `browsePage`, `lib/web.ts`. Needs `BROWSER_WS_ENDPOINT`; optional `BROWSER_STORAGE_STATE` cookies. Off by default. |
| Edit a page | missing | `browse_page` clicks and types inside a remote browser. Nothing is saved and no site is changed. |
| Generate an image | missing | No image call anywhere in `app/`, `lib/` or the dependencies. |
| Call a model | real | `aiChat`, `aiDocument` in `lib/ai.ts`. Default router `openrouter/free` or `OPENAI_API_KEY`. CMO may use nanobot (`lib/nanobot.ts`). |
| Send an email | missing | No mail library or route in `package.json` or `app/api/`. |
| Post to a social site | missing | No client in the code. The `channels` table in `lib/db.ts` is never read or written: stub. |
| Touch the database | missing as a tool | No SQL or query tool. Agents reach fixed handlers only through `POST /api/action`. |
| MCP web tools | real, needs a token | `POST /api/mcp` (`app/api/mcp/route.ts`) exposes the same three web tools to the nanobot when `MCP_TOKEN` is set. |
| Schedule a job | real, draft only | `create_job` and `manage_jobs` in `cmoReply` (`lib/ai.ts`), backed by `lib/jobs-store.ts`. A run writes a draft; nothing is published. |

## 3. Scheduling

**Real, as of 2026-12-11.** The `jobs` and `job_runs` tables are in `SCHEMA_STATEMENTS` (`lib/db.ts`). The CMO creates rows with `create_job`, one per time (`lib/ai.ts`, `lib/jobs-store.ts`), and `app/api/cron/tick/route.ts` runs due jobs through `aiDocument`. Three triggers call it: GitHub Actions every 5 minutes (`.github/workflows/tick.yml`), a visit to the office (`tickOnUse`, `lib/tick.ts`), and the daily Vercel cron as a backstop. A `CRON_SECRET` header is required. See `docs/jobs.md`.

A tick claims a job with one `UPDATE` before it runs, so two overlapping ticks cannot fire it twice (`runDueJobs`, `lib/jobs.ts`). Each tick runs at most 5 jobs, inside one request. There is still no separate worker process and no queue.

## 4. Publishing

**Drafts real, publishing not offered in the UI (as of 2026-12-15).** Agent text lands in `drafts` (`lib/db.ts`, `lib/drafts.ts`), where the owner can read, edit, approve, copy and download it. The office offers no Publish button: the owner exports a draft and posts it themselves. The backend queue still exists (`docs/publish.md`): an approved draft can be queued through the `draft-publish` action, with one claim per draft, three attempts and `sent_copy` kept before the network call. Email has a real sender when SMTP is set (`lib/publish/senders.ts`, nodemailer); Substack, LinkedIn and X are stubs and answer “not connected”. The Connections panel says plainly that Polema does not connect to other apps yet, lists what works today (drafts, the daily run, calendar, review, export) and what is not live (outside connections, automatic posting, live analytics). Nothing is connected, so nothing leaves the product from the UI. The only other outbound write is the network waitlist (`app/api/network/route.ts`). A new account gets its first brand at sign-up and fills the brief from the onboarding answers (`profile-save`, `app/api/action/route.ts`).

## 5. Approval

**Real for drafts, stub for agents.** A draft has `status` and `approved_at` (`drafts`). Approve means the owner read the text and said yes (`draft-status`, `approveDraft`); the state shows on the draft and the body says “Approved · ready to copy or download. Polema does not post to other apps.” The approval check repeats at queue time and at send time, inside the `UPDATE` (`lib/publish/store.ts`), so an unapproved draft cannot go out. Editing an approved draft returns it to Draft, so the yes always points at the text on screen. The per-agent `approved` boolean is still only cosmetic: Agent jobs and documents are produced without it (`setFlag`, Team panel). No approve-before-publish flow exists because publishing does not exist.

## 6. Memory

**Real for text, narrow.** One row per user in `office_profiles` (`lib/db.ts`): website, sells, audience, pain, stage, goal, channels, budget, traction, voice, competitors, complete. It is read by `profileFromRow` and sent on every CMO turn (`profileLines` in `lib/profile.ts`; `companyFile` in `lib/ai.ts`).

A row in `brands` holds the brief of one brand: name, what the company does, audience, voice rules, offer, proof points, banned words, a style sample and channel notes (`docs/brand-memory.md`). An owner can have several brands (`docs/brands.md`). A switcher above Jobs picks the current brand, and jobs, drafts and the panel read only that brand. `brandPrompt` in `lib/brand.ts` puts the brief into the system prompt of the CMO, every delegated specialist, a specialist chat and every desk document, with the rule that no number may be invented. A draft keeps the brief text it was written with (`drafts.brand_name`, `drafts.brand_snapshot`) and its `brand_id`, so a later edit does not rewrite history. Each save is a version row in `brand_profile_versions`, per brand, and the panel can view and restore them. Brands can be archived and restored. Limits: no per-agent voice, no cross-brand view, no delete.

Chats persist in `conversations` and `messages`. Each CMO conversation stores a `nanobot_chat_id`, so nanobot keeps its own session memory (`lib/nanobot.ts`). The CMO brief also gets the last 8 document titles and, when the thread is empty, recent messages from other threads (`chat` case).

Not stored: a separate voice guide, a positioning doc, past campaign results, or anything learned from a reply. Only the brief fields persist.

## 7. Assets

**Partial.** Agents create `documents` rows: title, kind, body, `created_at`. They are insert-only, with no version and no edit or delete (`app/api/action/route.ts`). The UI lists three as "Recent deliverables" (`components/OfficeChat.tsx`) and one per desk card.

`media` holds human video uploads only: 60 MB cap, bytes stored as base64 in `media_chunks` in Postgres (`app/api/media/route.ts`, `app/api/media/[id]/route.ts`). Agents see a clip's name, length and shape, never its content. No image, sheet or design assets. No named library with versions.

## 8. Campaigns and calendar

**Partial.** There is no campaign table, but the month now has a real view. Every draft already carries `planned_at`, `channel` and a publish state, so the Calendar panel (`docs/calendar.md`) groups the current brand's drafts by planned day and draws a Monday-first month grid with a lime dot on today. The counts line is per brand. A day opens its own small list, and an item opens the draft. The month lives in the URL (`?month=YYYY-MM`). `lib/calendar.ts` holds the pure grouping and `npm run test:calendar` proves it. Missing: no way to move a draft to another day, no campaign grouping, and the month reads only the newest 80 drafts.

## 9. Numbers

**Missing.** Nothing reads open rate, clicks, followers or spend. There is no analytics key in `.env.example` and no import route. Reports are text, and the house rules forbid invented numbers (`lib/ai.ts`); the model has to ask the user for the data.

## 10. Notifications

**Missing.** No email, push or webhook sender. Nothing tells the owner that a job finished or needs a yes. Everything appears only inside `/office`.

## 11. Accounts and projects

**One roster per account.** The brand list is per owner and can hold several brands, but the team is one roster: `agents` is unique on `(user_id, role)` (`lib/db.ts`), so the CMO and the nine specialists are shared by every brand. `office_profiles` is still keyed by `user_id`.

## 12. Limits

- **10 customers:** fine, with one Postgres database, one Vercel function and a 120 s request. The 60 MB clips sit in Postgres as base64 rows (`media_chunks`), so storage grows fast.
- **100 customers:** free-model rate limits and 45 s hedging arrive first (`HEDGE_DELAY_MS`, `app/api/action/route.ts`); every turn loads 12 history messages, 400 messages, 60 documents and 24 clips per office load (`app/office/page.tsx`), and nothing runs in the background.
- **1,000 customers:** the shared database, in-database media, `ensureSchema` on cold start and a single request per turn run out first; with no queue, one slow model call holds a request, and every account shares the same model keys and rate limit.
