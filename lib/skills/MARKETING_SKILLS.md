# Marketing skill pack

`marketingskills.json` holds condensed, operational versions of nine skills from
[coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills),
pinned at commit `68882ca594fc09dccb6385118df4b06ded66a26e`.

They are summaries, not the full skills: file-reading steps, tool assumptions and
long reference material are removed so each body can sit in a prompt. The source's
evidence and no-AI-tells rules are kept where they applied. Each skill now tells the
model to search the web or tools when it needs current facts, examples or context.

The app does not dump the whole pack into the prompt. `lib/skills.ts` picks only
the skill (or two) that match the task and recent thread, then sends those bodies.

Licensed under the MIT License. See `LICENSE.marketingskills`.
Copyright (c) 2025 Corey Haines.

| Desk | JSON key | Source skill |
| --- | --- | --- |
| Chief Marketing Officer | `cmo` | `skills/marketing-plan` |
| Content Strategist | `content` | `skills/content-strategy` |
| SEO Lead | `seo` | `skills/seo-audit` |
| Paid Media Buyer | `paid` | `skills/ads` |
| Email Marketer | `email` | `skills/emails` |
| Social Manager | `social` | `skills/social` |
| Brand Designer | `brand` | `skills/image` |
| Analytics Lead | `analytics` | `skills/analytics` |
| Copywriter | `copy` | `skills/copywriting` |
| Video Editor | `video` | `skills/social` + `skills/ads` (video sections), condensed for cutting |
