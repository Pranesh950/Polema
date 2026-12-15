# Scheduled jobs

An agent job runs on its own, writes a draft into the office, and stores a run
row. It never publishes anything.

## How a job runs

1. `jobs` holds the task, the specialist, the cadence and the next run time.
2. A tick finds jobs whose `next_run_at` is due, claims each one with a single
   `UPDATE … where next_run_at <= now`, and writes a `job_runs` row (`running`).
3. The job runs through `aiDocument` (`lib/tick.ts`), with the owner's company
   file and the job instruction. The result and the end time go on the run row.
4. `next_run_at` moves to the next real slot. A missed slot is never replayed.

A job that starts more than 10 minutes after its planned time is marked late
(`planned_at`, `late` on `job_runs`). The run row says it ran late and shows the
planned time. The next run still points at the next real slot, so a daily note
runs once, never several times.

## What triggers a tick

| Trigger | When | Notes |
| --- | --- | --- |
| GitHub Actions, `.github/workflows/tick.yml` | Every 5 minutes | The main trigger. Free. |
| Opening the office or the chat, `tickOnUse()` | After the page is sent | At most once per 60 seconds per server process, never blocking. |
| Vercel cron, `vercel.json` | Daily, 00:05 UTC | Backstop only. The free plan allows one run a day. |

All three call the same code. The claim makes the route safe to call every
minute, and a tick runs at most 5 jobs.

## Setup, once

The repo owner must add `CRON_SECRET` in two places. The secret is one long
random string; both places must have the same value.

1. **Vercel** (for the daily backstop): Project → Settings → Environment
   Variables → add `CRON_SECRET` for Production → redeploy.
2. **GitHub** (for the 5-minute trigger): the repository on GitHub → Settings →
   Secrets and variables → Actions → New repository secret → name
   `CRON_SECRET`, paste the same value → Add secret.

The GitHub workflow fails with a clear message until the secret exists. GitHub
never shows the value again, so keep it somewhere safe.

## Check it

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://polema.studio/api/cron/tick
```

The JSON says what the tick did:

```json
{ "ok": true, "at": "2026-12-11T09:00:04.120Z", "due": 3, "ran": 3, "failed": 0, "skipped": 0, "late": 0, "sent": 0, "sendFailed": 0, "retrying": 0, "ms": 8120 }
```

- `due`: jobs that were due.
- `ran`: jobs that wrote a draft.
- `failed`: jobs whose run failed; the error is on the run row.
- `skipped`: jobs another tick had already claimed.
- `late`: runs that started after their planned time.
- `sent`, `sendFailed`, `retrying`: queued drafts the tick sent, failed for good, or will retry. See `docs/publish.md`.

Without a header, or with the wrong one, the route answers 401. With no
`CRON_SECRET` set on the server it answers 503.

## Limits

- GitHub can delay a scheduled run by a few minutes when its runners are busy.
- GitHub turns off a scheduled workflow after 60 days without repository
  activity. Any push or commit turns it back on.
- A tick runs at most 5 jobs, inside one request.
- A run needs a model key (`OPENROUTER_API_KEY` or `OPENAI_API_KEY`). Without
  one the run fails with that error on the row.
- The draft stays inside the product. Nothing is sent or posted.
