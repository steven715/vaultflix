import { useEffect, useEffectEvent } from 'react'
import { useMedia } from '@videojs/react'
import { SEEK_STEP_SECONDS } from './seekStep'

interface MediaSessionBridgeProps {
  title?: string
  artworkUrl?: string
  /** Offers "next track" on the lock screen and headset when set. */
  onNext?: () => void
}

function seekBy(media: HTMLMediaElement, delta: number) {
  const end = Number.isFinite(media.duration) ? media.duration : Infinity
  media.currentTime = Math.min(end, Math.max(0, media.currentTime + delta))
}

/**
 * Lets the lock screen, a headset or the keyboard's media keys drive the
 * player (Media Session API). Renders nothing.
 */
export default function MediaSessionBridge({ title, artworkUrl, onNext }: MediaSessionBridgeProps) {
  const media = useMedia()

  useEffect(() => {
    if (!('mediaSession' in navigator) || !title) return
    const session = navigator.mediaSession
    session.metadata = new MediaMetadata({
      title,
      artwork: artworkUrl ? [{ src: artworkUrl }] : [],
    })
    return () => {
      session.metadata = null
    }
  }, [title, artworkUrl])

  useEffect(() => {
    if (!('mediaSession' in navigator) || !(media instanceof HTMLMediaElement)) return
    const session = navigator.mediaSession
    const el = media
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void el.play().catch(() => {})],
      ['pause', () => el.pause()],
      ['seekbackward', (d) => seekBy(el, -(d.seekOffset ?? SEEK_STEP_SECONDS))],
      ['seekforward', (d) => seekBy(el, d.seekOffset ?? SEEK_STEP_SECONDS)],
      ['seekto', (d) => {
        if (d.seekTime != null) el.currentTime = d.seekTime
      }],
    ]
    // A browser throws on an action it does not know; skip that one.
    const registered = handlers.filter(([action, handler]) => {
      try {
        session.setActionHandler(action, handler)
        return true
      } catch {
        return false
      }
    })

    function reportPosition() {
      // Older Safari has the session but not its position state.
      if (!('setPositionState' in session)) return
      if (!Number.isFinite(el.duration) || el.duration <= 0) return
      session.setPositionState({
        duration: el.duration,
        playbackRate: el.playbackRate,
        position: Math.min(el.currentTime, el.duration),
      })
    }
    const positionEvents = ['durationchange', 'ratechange', 'seeked', 'play', 'pause']
    positionEvents.forEach((name) => el.addEventListener(name, reportPosition))

    return () => {
      positionEvents.forEach((name) => el.removeEventListener(name, reportPosition))
      registered.forEach(([action]) => session.setActionHandler(action, null))
      if ('setPositionState' in session) session.setPositionState()
    }
  }, [media])

  const hasNext = onNext !== undefined
  const next = useEffectEvent(() => onNext?.())
  useEffect(() => {
    if (!('mediaSession' in navigator) || !hasNext) return
    const session = navigator.mediaSession
    session.setActionHandler('nexttrack', () => next())
    return () => session.setActionHandler('nexttrack', null)
  }, [hasNext])

  return null
}
