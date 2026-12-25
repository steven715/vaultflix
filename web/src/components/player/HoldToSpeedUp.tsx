import { useEffect, useEffectEvent, useState } from 'react'
import { useContainer, useMedia } from '@videojs/react'

const HOLD_MS = 500
const HOLD_RATE = 2

interface HoldToSpeedUpProps {
  /**
   * Called with the temporary speed just before it is applied, and with null
   * just before it is taken away, so the caller can keep it out of the
   * remembered speed.
   */
  onHoldRateChange: (rate: number | null) => void
}

/**
 * Press and hold the picture to play at 2x; release to return to the speed
 * before. Lives inside the skin so it shares the player's container and media.
 */
export default function HoldToSpeedUp({ onHoldRateChange }: HoldToSpeedUpProps) {
  const container = useContainer()
  const media = useMedia()
  const [active, setActive] = useState(false)
  const notify = useEffectEvent(onHoldRateChange)

  useEffect(() => {
    if (!container || !(media instanceof HTMLMediaElement)) return
    const el = media
    let timer: number | undefined
    let pointerId: number | null = null
    let rateBefore: number | null = null
    let touch = false

    function start() {
      timer = undefined
      if (el.paused || el.ended) return
      rateBefore = el.playbackRate
      notify(HOLD_RATE)
      el.playbackRate = HOLD_RATE
      setActive(true)
    }

    // Ends the hold. `restore` is false when the speed was changed from outside
    // meanwhile: that speed stands.
    function stop(restore = true) {
      window.clearTimeout(timer)
      timer = undefined
      pointerId = null
      if (rateBefore === null) return
      const rate = rateBefore
      rateBefore = null
      notify(null)
      if (restore) el.playbackRate = rate
      setActive(false)
    }

    function onPointerDown(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return
      // Only the picture itself: controls, the progress bar and overlays keep
      // their own press behaviour.
      if (e.target !== el && e.target !== container) return
      stop()
      touch = e.pointerType === 'touch'
      pointerId = e.pointerId
      timer = window.setTimeout(start, HOLD_MS)
    }

    function onPointerEnd(e: PointerEvent) {
      if (e.pointerId === pointerId) stop()
    }

    // The viewer picked a speed (or the video reloaded) during the hold.
    function onRateChange() {
      if (rateBefore !== null && el.playbackRate !== HOLD_RATE) stop(false)
    }

    // A long touch on a video opens the browser's own menu; the hold replaces it.
    function onContextMenu(e: Event) {
      if (touch && (timer !== undefined || rateBefore !== null)) e.preventDefault()
    }

    const end = () => stop()
    function onVisibilityChange() {
      if (document.hidden) stop()
    }

    container.addEventListener('pointerdown', onPointerDown)
    container.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('ratechange', onRateChange)
    el.addEventListener('pause', end)
    el.addEventListener('ended', end)
    // In the capture phase: released anywhere, even over a control that stops
    // the event from bubbling.
    window.addEventListener('pointerup', onPointerEnd, true)
    window.addEventListener('pointercancel', onPointerEnd, true)
    window.addEventListener('blur', end)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      stop()
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('ratechange', onRateChange)
      el.removeEventListener('pause', end)
      el.removeEventListener('ended', end)
      window.removeEventListener('pointerup', onPointerEnd, true)
      window.removeEventListener('pointercancel', onPointerEnd, true)
      window.removeEventListener('blur', end)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [container, media])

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
