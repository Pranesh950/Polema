# Publishing

A draft can leave the product only through a channel in `lib/publish/`. Every
channel ships **not connected**. Email has a real sender that needs SMTP
settings; Substack, LinkedIn and X are stubs that answer with a clear error.

Nothing is connected today, and no secret is asked for in the app. The office
UI offers no Publish button: the owner copies or downloads a draft and posts it
themselves. The Connections panel says this plainly and lists what works today.

## States

A draft has one publish state (`drafts.publish_status`):

| state | meaning |
| --- | --- |
| `not_queued` | Nobody asked for a send. |
| `queued` | Waiting for the next tick, or waiting out a retry delay. |
| `sending` | One sender claimed it and is on the network now. |
| `sent` | The channel took it. `published_at` holds the time. |
| `failed` | Three attempts failed. `publish_error` holds the error. |

`destination` is the account name, or the recipient list for email. It is asked
once and kept on the draft.

## The rule that cannot be skipped

Only an `approved` draft can be queued, and only an `approved` draft can be
sent. The check is in two places:

1. the office UI offers no publish action, so a draft leaves only by copy or download;
2. the `draft-publish` action, the queue and the claim each repeat the approval
   check inside their `UPDATE` (`lib/publish/store.ts`). A draft reopened in
   another tab cannot slip through.

## One sender, one copy

Both the cron tick (`lib/tick.ts`) and the `draft-publish` action call the same
function (`publishNow`). It claims a row with one conditional `UPDATE` from `queued` to
`sending`, and that same statement copies the body into `sent_copy`. A second
tick sees `sending`, fails the claim and skips. A second click on a sending or
sent draft is refused.

A failed send is queued again with a growing wait: 30 seconds, then 2 minutes.
After three attempts it is marked `failed` and the error stays on the draft.
A new `draft-publish` call queues it again and clears the attempt count.

## Channels

| Channel | State | What it needs to go live |
| --- | --- | --- |
| Substack | Not connected | A publication URL and an API key that can create posts (`POST /api/v1/posts`). |
| LinkedIn | Not connected | An app with `w_member_social`, an OAuth redirect URL, and the account URN. Tokens last about 60 days. |
| X | Not connected | An app with read and write permission, an API key and a user token with `tweet.write`. |
| Email | Real, keyless | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in the deployment environment. |

The Connections panel states that Polema does not connect to other apps yet and
that nothing is sent to Substack, LinkedIn, X, Instagram or email. It has no
Connect button and collects no secret.

### Email settings

```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=postmaster@example.com
SMTP_PASS=...
SMTP_FROM=Polema <postmaster@example.com>
```

Port 465 uses TLS, other ports use STARTTLS. Without all five values the send
fails with `email is not configured`, and that error appears on the draft.

The recipient list is the email destination: commas, semicolons or new lines.
Every address is checked before the send.

## What is missing before a real post

- An account and a key for each of Substack, LinkedIn and X. No OAuth flow is
  built, so a token cannot be obtained in the app.
- A connection screen that stores a credential safely (encrypted at rest, never
  in a page or a log). Today the panel says it is not wired.
- A real network call per channel: the stub `send()` only throws.
- Media and formatting: the send is plain text today, so a post with images,
  tags, mentions or a cover image needs more.
- A webhook or poll to confirm the platform accepted the post, and a way to
  handle a delete or an edit after a send.
- Rate limits and a per-channel queue limit, so a burst cannot trip an API.
- An audit reason on each send (who clicked, when) beyond the timestamps we
  keep now.
