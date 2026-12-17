# The office chat: design rules

This screen is ours. We take one habit from each product and none of the surface.

- Perplexity: quiet chrome. Small nav, few lines, the answer is the loudest thing.
- ChatGPT: air. A big greeting, one clear input, a send button that shows its state.
- Anthropic: warm calm. A wide readable column and small muted meta lines, no boxes.

## Type

Two faces, both shipped from `public/fonts` as Latin woff2 with `font-display: swap`.

- **Archivo** — wordmark, greeting, section headings, agent names, any number that must stand out.
- **Instrument Sans** — every other piece of UI and body text.

One scale, used everywhere:

| px | use |
| --- | --- |
| 11 | section labels, the document label, the Beta chip |
| 12 | meta lines, run line, dates, note under the composer |
| 13 | nav, buttons, chips, agent name, document titles |
| 14 | search field, deliverable rows |
| 15 | body and messages, line-height 1.65, max 68 characters |
| 20 | headings inside an answer |
| 34 | the greeting, weight 600, letter-spacing -0.02em |

## Radius

One scale, nothing else.

- **10 px** small controls: nav rows, buttons, tool buttons, search field.
- **16 px** the composer.
- **999 px** pills, avatars, the active bar, dots.

## Colour

- Cream `#F7F3EC` — the page.
- Peach `#F9EDE1` — the sidebar, and a deeper peach for the user's pill.
- Ink `#191512` — text and icons.
- Muted ink at 62% — meta, labels, second lines.
- Faint ink at 42% — placeholders and quiet marks.
- Lime `#C6F24E` — **state only**: the active row bar, the focus ring, the run line's live dot, the send button when there is text. Never a large fill.

Washes are ink at 6% (hover, chips, search field). No other colour.

No cards and no borders. The composer is a flat row, not a box. No shadows, gradients, blur, glow or emoji. Motion is 140–160 ms ease-out, on hover and focus only.

## Parts

- **Sidebar** — peach, 30 px rows, 18 px single-stroke icons. It holds the wordmark, New, Search, Office, the brand switcher, Jobs, Drafts, Calendar, Connections, Brand, Ad network, the chat list, the plan line and the account. The chat list has no group labels; Beta is plain text, not a pill. A row shows only a real chat title, never "New chat", and the list never repeats one. It is the quiet frame.
- **Empty state** — air above, the 34 px Archivo greeting, one quiet line, two plain start lines, the composer, and three suggestion pills. It should read as a page, not a dashboard.
- **Suggestion chips** — 6% ink wash, pill, no border. One click fills the composer.
- **Messages** — the user is a right-aligned peach pill at 15 px, 12 px padding, 10 px radius, 16 px above the answer. The agent's name and role appear once at the top of the thread; later answers are the full column, with a muted run line when steps ran.
- **Thread header** — 44 px, page colour, the chat title at 13 px. It fades in when the thread scrolls; on a phone it stays visible, with the menu button beside the title.
- **Action marks** — 16 px at 55% ink in 28 px boxes, 8 px apart. They appear on hover on a desktop and stay at 40% on a touch screen.
- **Composer** — a flat row with no box or border: attach button, input and send button. A lime ring shows focus. The square send button is quiet until there is text, then lime.
- **Run line** — unchanged behaviour. One 12 px muted line; the live mark is a lime dot; the steps open in order under it.
- **Deliverables** — a plain list of titles and dates, hidden when there are none. Job and draft rows under an answer are plain rows, not cards. A document opened in the chat sits on the page with no border. No thumbnails, so the page stays flat.
- **Phone at 390** — the sidebar is a drawer with the same 10 px radius controls. The menu button is the only chrome on top. Nothing scrolls sideways.
