import { useCallback, useRef } from 'react'
import type { CSSProperties, ReactNode, Ref, SyntheticEvent, VideoHTMLAttributes } from 'react'
import { createPlayer, errorFeature, orientationLockFeature } from '@videojs/react'
import { createI18n } from '@videojs/react/i18n'
import '@videojs/react/i18n/locales/zh-TW/register'
import { Video, videoFeatures } from '@videojs/react/video'
import { VideoSkin } from '@/components/videojs/video/skin'
import HoldToSpeedUp from '@/components/player/HoldToSpeedUp'
import MediaSessionBridge from '@/components/player/MediaSessionBridge'
import { applyPlayerPreferences, rememberPlaybackRate, rememberVolume } from '@/lib/playerPreferences'

// Media errors belong to the Stream Source: it retries a Stream Token refresh
// and reports failures through the page. Video.js's own error dialog would pop
// up in the middle of a refresh that is about to succeed.
const { Player } = createPlayer({
  features: [...videoFeatures.filter((feature) => feature !== errorFeature), orientationLockFeature],
})

// No loader: only zh-TW ships. The default provider's loader would make the
// bundler emit a chunk for every Video.js locale, all of them precached.
const { I18nProvider } = createI18n()

const skinStyle = {
  '--media-accent-color': 'var(--color-accent)',
  '--media-accent-text-color': 'var(--color-accent-ink)',
  '--media-border-radius': 'var(--radius-lg)',
  '--media-border-color': 'var(--color-border)',
  '--media-font-family': 'var(--font-sans)',
  '--media-controls-before-start': 'visible',
} as CSSProperties

// The video's `src` is deliberately not accepted: the Stream Source sets it.
type VideoProps = Pick<VideoHTMLAttributes<HTMLVideoElement>, 'preload'>

interface PlayerFrameProps extends VideoProps {
  /** The element the Stream Source and the Playback Session drive. */
  videoRef: Ref<HTMLVideoElement>
  /** Shown over the picture in fullscreen and on the lock screen. */
  title?: string
  /** Picture for the lock screen's media controls. */
  artworkUrl?: string
  /** Layers drawn over the picture, inside the player so fullscreen keeps them. */
  overlay?: ReactNode
}

/**
 * The player's frame: a plain <video> wrapped in Video.js controls. Playback
 * itself stays with whoever holds `videoRef`.
 */
export default function PlayerFrame({ videoRef, title, artworkUrl, overlay, ...videoProps }: PlayerFrameProps) {
  // The press-and-hold speed is temporary: it must not become the remembered
  // speed. Any other speed set meanwhile is the viewer's choice and is kept.
  const holdRateRef = useRef<number | null>(null)
  const handleHoldRateChange = useCallback((rate: number | null) => {
    holdRateRef.current = rate
  }, [])

  function handleRateChange(e: SyntheticEvent<HTMLVideoElement>) {
    if (e.currentTarget.playbackRate !== holdRateRef.current) rememberPlaybackRate(e.currentTarget)
  }

  return (
    <I18nProvider locale="zh-TW">
      <Player title={title} orientationLockType="auto">
        <VideoSkin
          className="aspect-video h-auto w-full select-none [-webkit-touch-callout:none]"
          style={skinStyle}
        >
          <Video
            {...videoProps}
            ref={videoRef}
            playsInline
            fallback={null}
            onLoadedMetadata={(e) => applyPlayerPreferences(e.currentTarget)}
            onVolumeChange={(e) => rememberVolume(e.currentTarget)}
            onRateChange={handleRateChange}
          />
          {overlay}
          <HoldToSpeedUp onHoldRateChange={handleHoldRateChange} />
          <MediaSessionBridge title={title} artworkUrl={artworkUrl} />
        </VideoSkin>
      </Player>
    </I18nProvider>
  )
}
