import { useMemo, type PointerEvent } from 'react'

/** Leans `element` toward a point: the corner under the pointer moves away, by at most `max` degrees. */
export function leanToward(element: HTMLElement, box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number, max: number): void {
  const across = Math.min(1, Math.max(0, (x - box.left) / (box.width || 1)))
  const down = Math.min(1, Math.max(0, (y - box.top) / (box.height || 1)))
  element.style.setProperty('--tilt-x', `${((0.5 - down) * 2 * max).toFixed(2)}deg`)
  element.style.setProperty('--tilt-y', `${((across - 0.5) * 2 * max).toFixed(2)}deg`)
  element.style.setProperty('--glare-x', `${(across * 100).toFixed(1)}%`)
  element.style.setProperty('--glare-y', `${(down * 100).toFixed(1)}%`)
}

export function levelOut(element: HTMLElement): void {
  for (const name of ['--tilt-x', '--tilt-y', '--glare-x', '--glare-y']) element.style.removeProperty(name)
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Pointer handlers for an element with the `tilt` class (src/motion.css). Touch does nothing, because it scrolls. */
export function useTilt(max: number) {
  return useMemo(
    () => ({
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (event.pointerType !== 'mouse' || prefersReducedMotion()) return
        const element = event.currentTarget
        leanToward(element, element.getBoundingClientRect(), event.clientX, event.clientY, max)
        element.dataset.tilting = ''
      },
      onPointerLeave(event: PointerEvent<HTMLElement>) {
        const element = event.currentTarget
        delete element.dataset.tilting
        levelOut(element)
      },
    }),
    [max],
  )
}
