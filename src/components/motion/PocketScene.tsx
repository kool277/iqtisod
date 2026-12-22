import { memo, useEffect, useRef, type CSSProperties } from 'react'
import { BRAND_MARK } from '../Brand'
import { leanToward, prefersReducedMotion } from './useTilt'

const WALLS = [-1, -0.67, -0.33, 0, 0.33, 0.67, 1]
const SHEETS = [-0.08, 0, 0.08]
const DISCS = [-0.2, -0.1, 0, 0.1, 0.2]
const CARDS = [
  { y: '-3.4em', z: '-0.7em', light: '#6be08a', edge: '#1f9d45' },
  { y: '-2em', z: '0em', light: '#ffb84d', edge: '#ee7b00' },
  { y: '-0.6em', z: '0.7em', light: '#9b8cff', edge: '#4b48c8' },
]
const COINS = [
  { x: '13.6em', y: '-2.2em', z: '1.5em' },
  { x: '-3.6em', y: '1.2em', z: '2.4em' },
]

const vars = (values: Record<`--${string}`, string | number>) => values as CSSProperties

/** The pocket Jaybi is named after, with cards and coins, in CSS 3D. Decorative; it leans toward the mouse. */
export const PocketScene = memo(function PocketScene({ className = '' }: { className?: string }) {
  const lean = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !lean.current || prefersReducedMotion()) return
      leanToward(lean.current, { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }, event.clientX, event.clientY, 14)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [])
  return (
    <div aria-hidden="true" data-testid="pocket-scene" className={`pocket-scene ${className}`}>
      <div className="pocket-view">
        <div ref={lean} className="pocket-lean">
          <div className="pocket-stage">
            <span className="pocket-shadow" />
            <span className="pocket-back" />
            {CARDS.map((card, order) => (
              <span key={card.z} className="pocket-item" style={vars({ '--y': card.y, '--z': card.z, '--light': card.light, '--edge': card.edge, '--order': order })}>
                {SHEETS.map((depth, index) => (
                  <span key={depth} className="pocket-sheet" data-face={index === SHEETS.length - 1 ? '' : undefined} style={vars({ '--dz': `${depth}em` })}>
                    {index === SHEETS.length - 1 ? (
                      <>
                        <span className="pocket-chip" />
                        <span className="pocket-line" />
                      </>
                    ) : null}
                  </span>
                ))}
              </span>
            ))}
            {WALLS.map((depth) => (
              <span key={depth} className="pocket-wall" style={vars({ '--z': `${depth}em` })} />
            ))}
            <span className="pocket-front">
              <span className="pocket-stitch" />
              <span className="pocket-mark" dir="rtl" lang="ar">
                {BRAND_MARK}
              </span>
            </span>
            {COINS.map((coin) => (
              <span key={coin.x} className="pocket-coin" style={vars({ '--x': coin.x, '--y': coin.y, '--z': coin.z })}>
                <span className="pocket-rim" />
                {DISCS.map((depth, index) => (
                  <span
                    key={depth}
                    className="pocket-disc"
                    data-face={index === 0 || index === DISCS.length - 1 ? '' : undefined}
                    style={vars({ '--dz': `${depth}em`, '--turn': index === 0 ? '180deg' : '0deg' })}
                  />
                ))}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
})
