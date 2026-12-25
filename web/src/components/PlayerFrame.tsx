import type { CSSProperties, ReactNode, Ref, VideoHTMLAttributes } from 'react'
import { createPlayer, errorFeature } from '@videojs/react'
import { createI18n } from '@videojs/react/i18n'
import '@videojs/react/i18n/locales/zh-TW/register'
import { NeutralVideoSkin, Video, videoFeatures } from '@videojs/react/video'
import '@videojs/react/video/neutral-skin.css'

// The Stream Source owns playback errors: it refreshes an expired Stream Token
// and resumes. Video.js' own error dialog would flash during that recovery, so
// the player runs without the error feature.
const { Player } = createPlayer({
  features: videoFeatures.filter((feature) => feature !== errorFeature),
})

// No loader: only the zh-TW pack registered above ships. The default provider
// would emit every locale as a chunk, and the PWA precaches all chunks.
const { I18nProvider } = createI18n()

const skinStyle = {
  '--media-accent-color': 'var(--color-accent)',
  '--media-accent-text-color': 'var(--color-accent-ink)',
  '--media-border-radius': 'var(--radius-lg)',
  '--media-border-color': 'var(--color-border)',
  '--media-font-family': 'var(--font-sans)',
  '--media-controls-before-start': 'visible',
} as CSSProperties

// Only the <video> attributes the page needs. There is no src: the Stream
// Source sets it through videoRef.
type VideoProps = Pick<VideoHTMLAttributes<HTMLVideoElement>, 'preload' | 'onLoadedMetadata' | 'onVolumeChange'>

interface PlayerFrameProps extends VideoProps {
  videoRef: Ref<HTMLVideoElement>
  /** Drawn over the picture, also in fullscreen (HUD, "preparing" notice). */
  overlay?: ReactNode
}

// PlayerFrame draws Video.js controls around a plain <video>. Playback itself
// belongs to the Stream Source, which drives the element through videoRef.
export default function PlayerFrame({ videoRef, overlay, ...videoProps }: PlayerFrameProps) {
  return (
    <I18nProvider locale="zh-TW">
      <Player>
        {/* h-auto: the skin's own height: 100% resolves against the stretched
            flex column on desktop and breaks the 16:9 box. */}
        <NeutralVideoSkin className="aspect-video h-auto w-full" style={skinStyle}>
          <Video {...videoProps} ref={videoRef} playsInline fallback={null} />
          {overlay}
        </NeutralVideoSkin>
      </Player>
    </I18nProvider>
  )
}
