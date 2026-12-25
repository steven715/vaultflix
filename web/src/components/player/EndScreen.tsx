import { useEffect, useEffectEvent, useState } from 'react'
import { useMedia } from '@videojs/react'

export const COUNTDOWN_SECONDS = 8

export interface NextVideo {
  title: string
  thumbnailUrl?: string
}

interface EndScreenProps {
  /** The video that follows (Up Next); without one the screen only offers a replay. */
  next?: NextVideo
  /** Whether to count down and move on without being asked. */
  autoplay: boolean
  onPlayNext: () => void
}

/**
 * What the player shows once the video has ended: the next video with a
 * countdown, or just a replay. Sits under the control bar so seeking back and
 * leaving fullscreen still work.
 */
export default function EndScreen(props: EndScreenProps) {
  const media = useMedia()
  const [ended, setEnded] = useState(false)

  useEffect(() => {
    if (!(media instanceof HTMLMediaElement)) return
    const el = media
    const show = () => setEnded(true)
    const hide = () => setEnded(false)
    // Playing again, seeking back or loading another video ends the end screen.
    const hideOn = ['play', 'seeking', 'emptied']
    el.addEventListener('ended', show)
    hideOn.forEach((name) => el.addEventListener(name, hide))
    return () => {
      el.removeEventListener('ended', show)
      hideOn.forEach((name) => el.removeEventListener(name, hide))
    }
  }, [media])

  if (!ended || !(media instanceof HTMLMediaElement)) return null
  return <EndCard {...props} onReplay={() => void media.play().catch(() => {})} />
}

function EndCard({ next, autoplay, onPlayNext, onReplay }: EndScreenProps & { onReplay: () => void }) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS)
  const [cancelled, setCancelled] = useState(false)
  const counting = next !== undefined && autoplay && !cancelled
  const playNext = useEffectEvent(onPlayNext)

  useEffect(() => {
    if (!counting) return
    if (secondsLeft <= 0) {
      playNext()
      return
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [counting, secondsLeft])

  return (
    // data-interactive: a click on the card is not a tap on the picture.
    <div
      data-interactive
      className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 px-4 pb-12 pt-4 text-center"
    >
      {next ? (
        <div className="flex max-w-full flex-col items-center gap-2.5">
          <div role="status" className="font-mono text-xs tabular-nums text-muted">
            {counting ? `${secondsLeft} 秒後播放下一部` : '接著看'}
          </div>
          {next.thumbnailUrl && (
            <img
              src={next.thumbnailUrl}
              alt=""
              className="aspect-video w-44 rounded-lg object-cover media-max-lg:hidden"
            />
          )}
          <div className="line-clamp-2 max-w-xs text-sm font-medium text-cream">{next.title}</div>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              onClick={onPlayNext}
              className="rounded-pill bg-accent px-4 py-1.5 text-sm font-medium text-accent-ink transition-transform active:scale-95"
            >
              立即播放
            </button>
            {counting && (
              <button onClick={() => setCancelled(true)} className={quietButton}>
                取消
              </button>
            )}
            <button onClick={onReplay} className={quietButton}>
              重播
            </button>
          </div>
        </div>
      ) : (
        <button onClick={onReplay} className={quietButton}>
          重播
        </button>
      )}
    </div>
  )
}

const quietButton =
  'rounded-pill border border-white/25 px-4 py-1.5 text-sm text-cream transition-colors hover:bg-white/10 active:scale-95'
