'use client'

import { useEffect, useState } from 'react'

export type LiveStep = { key: string; label: string; agentId?: string }
export type LiveWork = { startedAt: number; activeAgentId: string | null; steps: LiveStep[] }
export type TeamAgent = { id: string; name: string; role: string; title: string; color: string }

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

function clock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function Tick() {
  return (
    <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7" />
    </svg>
  )
}

/**
 * The live view of one run. Every step comes from the server as it happens:
 * no invented steps and no fake progress bars. The orbit, bars and clock move
 * on their own so a long model call never looks frozen.
 */
export function RunProgress({ live, agents }: { live: LiveWork; agents: TeamAgent[] }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [live.startedAt])

  const current = live.steps[live.steps.length - 1] ?? null
  const done = live.steps.slice(0, -1)
  const activeId = live.activeAgentId ?? current?.agentId ?? agents[0]?.id ?? null

  const seen: string[] = []
  for (const step of live.steps) {
    if (step.agentId && !seen.includes(step.agentId)) seen.push(step.agentId)
  }
  if (activeId && !seen.includes(activeId)) seen.push(activeId)
  const people = seen
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent): agent is TeamAgent => Boolean(agent))

  const currentLabel = current?.label ?? 'Working on it'
  const activeAgent = people.find((agent) => agent.id === activeId) ?? null
  const elapsed = clock((now - live.startedAt) / 1000)

  return (
    <div className="oc__live">
      <div className="oc__live-head">
        <div className="oc__live-people" aria-hidden="true">
          {people.map((agent) => {
            const active = agent.id === activeId
            return (
              <span
                key={agent.id}
                className={active ? 'oc__live-person is-active' : 'oc__live-person is-done'}
                title={`${agent.name} · ${agent.title}`}
              >
                <span className="oc__live-orb">
                  <span className="oc__live-avatar" style={{ backgroundColor: agent.color }}>
                    {initials(agent.name)}
                  </span>
                  {active ? (
                    <span className="oc__live-orbit" />
                  ) : (
                    <span className="oc__live-check">
                      <Tick />
                    </span>
                  )}
                </span>
              </span>
            )
          })}
        </div>

        <div className="oc__live-status">
          <p className="oc__live-step" aria-live="polite">
            <span className="oc__live-label">{currentLabel}</span>
            <span className="oc__live-bars" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </p>
          <p className="oc__live-time">Working for {elapsed}</p>
        </div>
      </div>

      {done.length > 0 && (
        <ol className="oc__live-steps" aria-label="Completed steps">
          {done.map((step, index) => (
            <li key={`${step.key}-${index}`} className="oc__live-done">
              <span className="oc__live-tick" aria-hidden="true">
                <Tick />
              </span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      )}

      {activeAgent && <span className="sr-only">{activeAgent.name} is working.</span>}
    </div>
  )
}
