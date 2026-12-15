'use client'

import { useEffect, useRef, useState } from 'react'
import { AgentSprite } from '@/components/AgentSprite'
import { DeskScene } from '@/components/DeskScenes'

export type FlipRow = {
  id: string
  title: string
}

/** The line on each front and what the agent hands back on the back. */
const COPY: Record<string, { line: string; back: string }> = {
  cmo: { line: 'Runs the team. Answers you.', back: 'A plan you can read.' },
  content: { line: 'Plans the week.', back: 'A calendar with topics.' },
  seo: { line: 'Finds what people search.', back: 'Page outlines for a keyword.' },
  paid: { line: 'Plans where the ads go.', back: 'A plan with budget and targets.' },
  email: { line: 'Writes the email.', back: 'A draft you can send.' },
  social: { line: 'Writes the posts.', back: 'Post drafts, ready to copy.' },
  brand: { line: 'Sets the look.', back: 'A brand guide you can use.' },
  analytics: { line: 'Plans what to measure.', back: 'A measurement plan.' },
  video: { line: 'Plans the edit.', back: 'An edit plan for your clip.' },
  copy: { line: 'Writes the words.', back: 'Copy you can post.' },
}

/**
 * A list of desks, one hairline row each. A row flips on hover, and on a phone
 * each row flips in turn when the list scrolls into view. Only an open row on
 * screen runs its scene.
 */
export function FlipList({ rows }: { rows: FlipRow[] }) {
  const stack = useRef<HTMLDivElement | null>(null)
  const timers = useRef<number[]>([])
  const [open, setOpen] = useState<string[]>([])
  const [inView, setInView] = useState<string[]>([])

  // Each row reports when it is on screen, so its scene can stop when it leaves.
  useEffect(() => {
    const element = stack.current
    if (!element) return
    const items = Array.from(element.querySelectorAll<HTMLElement>('.flip__row'))
    const observer = new IntersectionObserver(
      (entries) => {
        setInView((prev) => {
          let next = prev
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.id
            if (!id) continue
            const has = next.includes(id)
            if (entry.isIntersecting && !has) {
              if (next === prev) next = [...prev]
              next = [...next, id]
            } else if (!entry.isIntersecting && has) {
              if (next === prev) next = [...prev]
              next = next.filter((item) => item !== id)
            }
          }
          return next
        })
      },
      { threshold: 0.3 },
    )
    items.forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [rows])

  useEffect(() => {
    const element = stack.current
    if (!element) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const onPhone = window.matchMedia('(hover: none)').matches
    if (!onPhone) return

    let started = false
    const clear = () => {
      timers.current.forEach((id) => window.clearTimeout(id))
      timers.current = []
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        clear()
        if (!entry.isIntersecting) {
          started = false
          setOpen([])
          return
        }
        if (started) return
        started = true
        rows.forEach((row, index) => {
          timers.current.push(
            window.setTimeout(
              () => setOpen((prev) => (prev.includes(row.id) ? prev : [...prev, row.id])),
              220 + index * 240,
            ),
          )
        })
      },
      { threshold: 0.15 },
    )

    observer.observe(element)
    return () => {
      observer.disconnect()
      clear()
    }
  }, [rows])

  return (
    <div className="flip" ref={stack}>
      {rows.map((row, index) => {
        const isOpen = open.includes(row.id)
        const copy = COPY[row.id] ?? { line: '', back: '' }
        const num = String(index + 1).padStart(2, '0')
        const className = [
          'flip__row',
          index === 0 ? 'flip__row--lead' : '',
          isOpen ? 'is-open' : '',
          inView.includes(row.id) ? 'is-live' : '',
        ]
          .filter(Boolean)
          .join(' ')
        return (
          <button
            key={row.id}
            type="button"
            className={className}
            data-id={row.id}
            aria-expanded={isOpen}
            onClick={() =>
              setOpen((prev) =>
                prev.includes(row.id) ? prev.filter((id) => id !== row.id) : [...prev, row.id],
              )
            }
          >
            <span className="flip__inner">
              <span className="flip__face">
                <span className="flip__num">{num}</span>
                <AgentSprite roleSlug={row.id} name={row.title} size={2} />
                <span className="flip__front">
                  <span className="flip__title">{row.title}</span>
                  <span className="flip__line">{copy.line}</span>
                </span>
                <span className="flip__hand">
                  <span className="flip__hand-label">Hands back</span>
                  <span className="flip__hand-line">{copy.back}</span>
                </span>
              </span>
              <span className="flip__back">
                <span className="flip__back-copy">
                  <span className="flip__back-head">
                    <span className="flip__num">{num}</span>
                    <span className="flip__title">{row.title}</span>
                  </span>
                  <span className="flip__hand-label">Hands back</span>
                  <span className="flip__hand-line">{copy.back}</span>
                </span>
                <span className="flip__scene">
                  <DeskScene id={row.id} />
                </span>
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
