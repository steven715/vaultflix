import { useEffect, useState } from 'react'
import { useContainer, useMedia } from '@videojs/react'

const HOLD_MS = 500
const HOLD_RATE = 2
// Controls keep their own press behaviour; a hold only counts on the picture.
const CONTROL_SELECTOR = 'button, a, input, [role="slider"], [role="menu"], [role="dialog"]'

interface HoldToSpeedUpProps {
  /** Called when the temporary speed-up starts and ends, before the rate changes. */
  onActiveChange?: (active: boolean) => void
}

/**
 * Press and hold the picture to play at 2x; release to return to the speed
 * before. Lives inside the skin so it shares the player's container and media.
 */
export default function HoldToSpeedUp({ onActiveChange }: HoldToSpeedUpProps) {
  const container = useContainer()
  const media = useMedia()
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (!container || !(media instanceof HTMLMediaElement)) return
    const el = media
    let timer: number | undefined
    let rateBefore: number | null = null
    let touch = false

    function start() {
      timer = undefined
      if (el.paused || el.ended) return
      rateBefore = el.playbackRate
      onActiveChange?.(true)
      el.playbackRate = HOLD_RATE
      setActive(true)
    }

    function stop() {
      window.clearTimeout(timer)
      timer = undefined
      if (rateBefore === null) return
      el.playbackRate = rateBefore
      rateBefore = null
      onActiveChange?.(false)
      setActive(false)
    }

    function onPointerDown(e: PointerEvent) {
      stop()
      if (!e.isPrimary || e.button !== 0) return
      if (e.target instanceof Element && e.target.closest(CONTROL_SELECTOR)) return
      touch = e.pointerType === 'touch'
      timer = window.setTimeout(start, HOLD_MS)
    }

    // A long touch on a video opens the browser's own menu; the hold replaces it.
    function onContextMenu(e: Event) {
      if (touch && (timer !== undefined || rateBefore !== null)) e.preventDefault()
    }

    function onVisibilityChange() {
      if (document.hidden) stop()
    }

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('contextmenu', onContextMenu)
    // Released or cancelled anywhere, also outside the player.
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      stop()
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [container, media, onActiveChange])

  return (
    <div
      role="status"
      className={`pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-pill bg-black/65 px-3 py-1 font-mono text-xs tabular-nums text-cream transition-opacity duration-150 ${
        active ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {active ? `${HOLD_RATE}x 快轉中` : ''}
    </div>
  )
}
