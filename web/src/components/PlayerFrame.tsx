import { useCallback, useRef } from 'react'
import type { CSSProperties, ReactNode, Ref, SyntheticEvent, VideoHTMLAttributes } from 'react'
import { createPlayer, errorFeature, orientationLockFeature } from '@videojs/react'
import { createI18n } from '@videojs/react/i18n'
import '@videojs/react/i18n/locales/zh-TW/register'
import { Video, videoFeatures } from '@videojs/react/video'
import { VideoSkin } from '@/components/videojs/video/skin'
import EndScreen from '@/components/player/EndScreen'
import type { NextVideo } from '@/components/player/EndScreen'
import type { Storyboard } from '@/types'
import HoldToSpeedUp from '@/components/player/HoldToSpeedUp'
import MediaSessionBridge from '@/components/player/MediaSessionBridge'
import NextButton from '@/components/player/NextButton'
import StoryboardTrack from '@/components/player/StoryboardTrack'
import TheaterButton from '@/components/player/TheaterButton'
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

// Theater mode: full width, 16:9 unless that is taller than the window leaves
// room for (the picture then sits between black bars).
const theaterSize = 'aspect-video h-auto lg:max-h-[calc(100dvh-10rem)]'

// The video's `src` is deliberately not accepted: the Stream Source sets it.
type VideoProps = Pick<VideoHTMLAttributes<HTMLVideoElement>, 'preload' | 'autoPlay'>

export type PlayerNext = NextVideo

/** Theater mode: the page gives the player its full width. */
export interface PlayerTheater {
  active: boolean
  onToggle: () => void
}

interface PlayerFrameProps extends VideoProps {
  /** The element the Stream Source and the Playback Session drive. */
  videoRef: Ref<HTMLVideoElement>
  /** Shown over the picture in fullscreen and on the lock screen. */
  title?: string
  /** Picture for the lock screen's media controls. */
  artworkUrl?: string
  /** Layers drawn over the picture, inside the player so fullscreen keeps them. */
  overlay?: ReactNode
  /**
   * Which video the page is on. What belongs to one video (the end screen and
   * its countdown) goes away the moment this changes, before the next one loads.
   */
  videoId?: string
  next?: PlayerNext
  theater?: PlayerTheater
  /** The Video's Storyboard: the scrub bar previews the frame under the pointer. */
  storyboard?: Storyboard
  /** The Video's length, so the Storyboard's last frame covers its tail. */
  durationSeconds?: number
}

/**
 * The player's frame: a plain <video> wrapped in Video.js controls. Playback
 * itself stays with whoever holds `videoRef`.
 */
export default function PlayerFrame({
  videoRef,
  title,
  artworkUrl,
  overlay,
  videoId,
  next,
  theater,
  storyboard,
  durationSeconds = 0,
  ...videoProps
}: PlayerFrameProps) {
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
          className={`w-full select-none [-webkit-touch-callout:none] ${theater?.active ? theaterSize : 'aspect-video h-auto'}`}
          style={skinStyle}
          startControls={next && <NextButton onNext={next.onPlay} />}
          endControls={theater && <TheaterButton {...theater} />}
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
          <EndScreen key={videoId} next={next} />
          {overlay}
          <HoldToSpeedUp onHoldRateChange={handleHoldRateChange} />
          <MediaSessionBridge title={title} artworkUrl={artworkUrl} onNext={next?.onPlay} />
        </VideoSkin>
        {storyboard && <StoryboardTrack key={videoId} storyboard={storyboard} durationSeconds={durationSeconds} />}
      </Player>
    </I18nProvider>
  )
}
