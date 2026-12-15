'use client'

import { useEffect, useState } from 'react'
import { AuthTrigger } from '@/components/AuthPanel'
import { ChatActions } from '@/components/ChatActions'

const REPLY =
  'Fix the onboarding. Show the first win in five minutes, then send the day-two email that asks them back.'

/** Pause after a character. Punctuation gets a beat, like a person typing. */
function waitAfter(char: string): number {
  if (char === '.') return 240
  if (char === ',') return 110
  return 24
}

/**
 * The hero chat. Vera thinks, then types her answer. The composer opens the
 * sign-up panel. Reduced motion shows the whole reply at once.
 */
export function VeraChat() {
  const [shown, setShown] = useState('')
  const [thinking, setThinking] = useState(true)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(REPLY)
      setThinking(false)
      setDone(true)
      return
    }

    let index = 0
    let timer = 0

    const tick = () => {
      index += 1
      setShown(REPLY.slice(0, index))
      if (index >= REPLY.length) {
        setDone(true)
        return
      }
      timer = window.setTimeout(tick, waitAfter(REPLY[index - 1]))
    }

    // A short beat of typing dots before the first word.
    timer = window.setTimeout(() => {
      setThinking(false)
      tick()
    }, 420)

    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div className="chat chat--mock">
      <div className="chat__scroll">
        <div className="chat__col">
          <div className="chat__group chat__group--you">
            <div className="chat__bubble">Nobody signs up after the trial. What next?</div>
          </div>

          <div className="chat__group chat__group--agent">
            <div className="chat__meta">
              <span className="chat__avatar" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="chat__name">Vera</span>
              <span className="chat__role">CMO</span>
            </div>
            <div className="chat__answer">
              <div className="chat__text">
                <span className="sr">{REPLY}</span>
                <div className="rich" aria-hidden="true">
                  {thinking ? (
                    <div className="typing">
                      <i />
                      <i />
                      <i />
                    </div>
                  ) : (
                    <p>
                      {shown}
                      {!done && <span className="chat__caret" />}
                    </p>
                  )}
                </div>
              </div>
              {done && <ChatActions text={REPLY} />}
            </div>
          </div>
        </div>
      </div>

      <footer className="chat__foot">
        <div className="chat__col">
          <AuthTrigger
            mode="signup"
            className="chat__composer chat__composer--link"
            ariaLabel="Sign up to ask Vera"
          >
            <span className="chat__placeholder">Ask about your ads, posts or the plan</span>
            <span className="chat__send" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            </span>
          </AuthTrigger>
          <p className="chat__note">Vera can make mistakes. Check the work.</p>
        </div>
      </footer>
    </div>
  )
}
