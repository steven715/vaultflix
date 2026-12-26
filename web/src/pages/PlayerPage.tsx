import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, Link, useNavigate, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { getVideo, listVideos } from '../api/videos'
import { saveProgress } from '../api/watchHistory'
import { addFavorite, removeFavorite } from '../api/favorites'
import { getTodayRecommendations } from '../api/recommendations'
import type { VideoDetail, VideoWithTags, RecommendationItem } from '../types'
import { formatDuration, formatFileSize, formatDate } from '../utils/format'
import { useToast } from '../contexts/ToastContext'
import AppShell, { Container } from '../components/AppShell'
import UpNextList from '../components/UpNextList'
import RecommendationList from '../components/RecommendationList'
import NetworkHud from '../components/NetworkHud'
import PlayerFrame from '../components/PlayerFrame'
import { ChevronLeft, HeartIcon, HeartFilled, CheckIcon, ShareIcon } from '../components/icons'
import { usePlaybackStats } from '../hooks/usePlaybackStats'
import { useStreamSource } from '../hooks/useStreamSource'
import { useStoredFlag } from '../hooks/useStoredFlag'
import { useMatchMedia } from '../hooks/useMatchMedia'
import { usePlaybackSession } from '../hooks/usePlaybackSession'
import type { PositionReason, StreamFailure } from '../lib/streamSource'
import { copyText } from '../lib/clipboard'

const streamFailureMessage: Record<StreamFailure, string> = {
  'media-error': '影片載入失敗',
  'stream-load-failed': '串流載入失敗',
  'preparing-timeout': '首次播放準備逾時,請稍後重試',
  'index-failed': '這部影片無法建立串流索引,請重新執行 Keyframe 補齊',
  'token-unavailable': '無法載入影片',
  'token-refresh-failed': '影片串流憑證更新失敗',
  unsupported: '此瀏覽器不支援串流播放',
}

export default function PlayerPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const [video, setVideo] = useState<VideoDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [favorited, setFavorited] = useState(false)
  // Kept with the id it was sampled for: after moving on, the previous page's
  // list stays on screen until the new one arrives, but is not "next" any more.
  const [upNext, setUpNext] = useState<{ forId: string; items: VideoWithTags[] }>({ forId: '', items: [] })
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([])
  const videoRef = useRef<HTMLVideoElement>(null)
  const [autoplayNext, setAutoplayNext] = useStoredFlag('vaultflix-autoplay-next', true)
  const [theater, setTheater] = useStoredFlag('vaultflix-theater', false)

  // Playback telemetry: stream inputs feed usePlaybackStats (bitrate-based
  // throughput estimate + TTFB matching), which must be mounted unconditionally
  // at the top level regardless of the loading/error early returns below.
  // The source file's bitrate says nothing about a transcoded stream (x264 picks
  // its own), so transcode reports no downlink estimate rather than a wrong one.
  const avgBitrateBps =
    video && video.play_mode !== 'transcode' && video.duration_seconds > 0
      ? (video.file_size_bytes * 8) / video.duration_seconds
      : null
  const streamPath = video
    ? video.play_mode === 'direct'
      ? video.stream_url
      : `/api/videos/${video.id}/hls`
    : null
  const { stats, getSessionSummary } = usePlaybackStats(videoRef, streamPath, avgBitrateBps)

  const [searchParams] = useSearchParams()
  const hudVisible =
    searchParams.get('hud') === '1' || localStorage.getItem('vaultflix-hud') === '1'

  useEffect(() => {
    let cancelled = false
    if (!id) return

    // Scroll to top when switching videos (e.g. via the up-next list).
    window.scrollTo({ top: 0 })

    const fetchVideo = async () => {
      try {
        const data = await getVideo(id)
        if (cancelled) return
        setVideo(data)
        setFavorited(data.is_favorited)
        setError('')
      } catch {
        if (!cancelled) {
          setError('無法載入影片')
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    fetchVideo()
    return () => {
      cancelled = true
    }
  }, [id])

  // Up-next column: 5 random other videos, excluding the current one. A random
  // sample (sort_by: 'random') rather than "newest", so the list differs on each
  // video you open instead of always showing the same latest few. Fetch 6 so that
  // excluding the current one (if it lands in the sample) still fills 5 rows.
  useEffect(() => {
    if (!id) return
    let cancelled = false
    listVideos({ page: 1, page_size: 6, sort_by: 'random' })
      .then((res) => {
        if (cancelled) return
        setUpNext({ forId: id, items: res.data.filter((v) => v.id !== id).slice(0, 5) })
      })
      .catch((err) => console.warn('failed to load up-next', err))
    return () => {
      cancelled = true
    }
  }, [id])

  // Today's recommendations (same source as the home page). Refetch on every
  // navigation — location.key changes even when navigating to the same :id, so
  // clicking another up-next item (or re-opening the same video) reloads these.
  useEffect(() => {
    let cancelled = false
    getTodayRecommendations(5)
      .then((items) => {
        if (!cancelled) setRecommendations(items.slice(0, 5))
      })
      .catch((err) => console.warn('failed to load recommendations', err))
    return () => {
      cancelled = true
    }
  }, [location.key])

  // Reporting for this Playback Session (Watch Progress, heartbeat, telemetry).
  const positionSet = usePlaybackSession({ mediaRef: videoRef, video, ready: !loading, summary: getSessionSummary })

  // The Stream Source moved the playback position itself (resume from Watch
  // Progress, or back to where a token-refresh reload interrupted): that jump is
  // not watch time.
  const handlePositionSet = useCallback(
    (seconds: number, reason: PositionReason) => {
      positionSet(seconds)
      if (reason === 'resume') toast.info(`從 ${formatDuration(seconds)} 繼續觀看`)
    },
    [positionSet, toast],
  )
  const stream = useStreamSource({ mediaRef: videoRef, video, ready: !loading, onPositionSet: handlePositionSet })

  // The next video is the first of this page's Up Next.
  const nextVideo = upNext.forId === id ? upNext.items[0] : undefined
  const nextVideoId = nextVideo?.id
  const playNext = useCallback(() => {
    // Arriving this way starts playing without another click.
    if (nextVideoId) navigate(`/videos/${nextVideoId}`, { state: { autoplay: true } })
  }, [nextVideoId, navigate])
  // Only on the way forward: the state stays in the history entry, and going
  // back to it (or reloading) should not start playing by itself.
  const navigationType = useNavigationType()
  const arrivedByAutoplay =
    navigationType === 'PUSH' && (location.state as { autoplay?: boolean } | null)?.autoplay === true
  // Theater mode gives up the side column, which only wide pages have.
  const hasSideColumn = useMatchMedia('(min-width: 1024px)')

  // Favorite toggle with optimistic UI
  const favoriteInFlightRef = useRef(false)
  async function handleFavoriteToggle() {
    if (!video || favoriteInFlightRef.current) return
    favoriteInFlightRef.current = true

    const prev = favorited
    setFavorited(!prev)

    try {
      if (prev) {
        await removeFavorite(video.id)
      } else {
        await addFavorite(video.id)
      }
    } catch {
      setFavorited(prev)
      toast.error(prev ? '取消收藏失敗' : '加入收藏失敗')
    } finally {
      favoriteInFlightRef.current = false
    }
  }

  function handleMarkWatched() {
    if (!video) return
    saveProgress(video.id, video.duration_seconds)
      .then(() => toast.success('已標記為看完'))
      .catch(() => toast.error('標記失敗'))
  }

  async function handleShare() {
    if (await copyText(window.location.href)) toast.success('連結已複製')
    else toast.error('複製連結失敗')
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">載入中…</div>
    )
  }

  const streamError = stream.status === 'failed' ? streamFailureMessage[stream.reason] : ''
  if (error || streamError || !video) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg">
        <div className="text-muted">{error || streamError || '影片不存在'}</div>
        <Link to="/" className="text-sm text-accent hover:underline">
          返回片庫
        </Link>
      </div>
    )
  }

  return (
    <AppShell showTabBar={false}>
      <Container className="py-6">
        <button
          onClick={() => navigate('/')}
          className="mb-5 flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-cream"
        >
          <ChevronLeft className="h-4 w-4" />
          返回片庫
        </button>

        {/* One grid in both layouts, so toggling theater mode moves the player
            without remounting it (a remount would restart playback). Outside
            theater mode the side column spans both rows and is usually the
            tallest: the second row takes the height it adds (1fr), or half of
            it would open up as a blank band under the player. */}
        <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr]">
          <div className={`min-w-0 lg:col-start-1 lg:row-start-1 ${theater ? 'lg:col-span-2' : ''}`}>
            <PlayerFrame
              videoRef={videoRef}
              preload="metadata"
              autoPlay={arrivedByAutoplay}
              videoId={id}
              title={video.title}
              artworkUrl={video.thumbnail_url || undefined}
              // The previous Video stays on screen until the next one has
              // loaded; its Storyboard must not preview the new one.
              storyboard={video.id === id ? video.storyboard : undefined}
              durationSeconds={video.duration_seconds}
              next={
                nextVideo && {
                  title: nextVideo.title,
                  thumbnailUrl: nextVideo.thumbnail_url || undefined,
                  autoplayNext,
                  onPlay: playNext,
                }
              }
              theater={hasSideColumn ? { active: theater, onToggle: () => setTheater(!theater) } : undefined}
              overlay={
                <>
                  {hudVisible && <NetworkHud stats={stats} />}
                  {stream.status === 'preparing' && (
                    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 text-center text-sm text-muted">
                      <div className="px-6">首次播放準備中，索引建立後將自動開始…</div>
                    </div>
                  )}
                </>
              }
            />
          </div>

          <div className="min-w-0 lg:col-start-1 lg:row-start-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h1 className="font-display text-2xl font-bold tracking-tight text-cream md:text-[32px]">
                {video.title}
              </h1>
              <div className="flex shrink-0 items-center gap-2">
                <ActionButton
                  active={favorited}
                  onClick={handleFavoriteToggle}
                  icon={favorited ? <HeartFilled className="h-4 w-4" /> : <HeartIcon className="h-4 w-4" />}
                  label={favorited ? '已收藏' : '收藏'}
                />
                <ActionButton
                  onClick={handleMarkWatched}
                  icon={<CheckIcon className="h-4 w-4" />}
                  label="標記已看"
                />
                <ActionButton
                  onClick={handleShare}
                  icon={<ShareIcon className="h-4 w-4" />}
                  label="分享"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted">
              <span className="text-accent">{video.resolution}</span>
              <span className="text-faint">·</span>
              <span>{formatDuration(video.duration_seconds)}</span>
              <span className="text-faint">·</span>
              <span>{formatFileSize(video.file_size_bytes)}</span>
              <span className="text-faint">·</span>
              <span>{formatDate(video.created_at)}</span>
            </div>

            {video.description && (
              <p className="mt-4 max-w-[760px] text-sm leading-relaxed text-muted">
                {video.description}
              </p>
            )}

            {video.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {video.tags.map((tag) => (
                  <span
                    key={tag.id}
                    className="rounded-pill bg-surface px-3 py-1 text-xs text-muted"
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Recommendations (top) + up next (below) */}
          <aside
            className={`min-w-0 max-lg:mt-3 lg:col-start-2 ${theater ? 'lg:row-start-2' : 'lg:row-span-2 lg:row-start-1'}`}
          >
            {recommendations.length > 0 && (
              <div className="mb-8">
                <h2 className="mb-3 font-display text-lg font-bold text-cream">今日推薦</h2>
                <RecommendationList items={recommendations} />
              </div>
            )}
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-cream">接著看</h2>
              <AutoplaySwitch on={autoplayNext} onChange={setAutoplayNext} />
            </div>
            <UpNextList items={upNext.items} />
          </aside>
        </div>
      </Container>
    </AppShell>
  )
}

function AutoplaySwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex items-center gap-2 text-xs text-muted transition-colors hover:text-cream"
    >
      自動連播
      <span
        className={`relative h-5 w-9 rounded-pill transition-colors ${on ? 'bg-accent' : 'bg-surface-2'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-cream transition-[left] ${on ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  )
}

function ActionButton({
  icon,
  label,
  onClick,
  active = false,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-pill border px-3.5 py-2 text-sm font-medium transition-colors active:scale-95 ${
        active
          ? 'border-fav/40 bg-fav/10 text-fav'
          : 'border-border bg-surface text-muted hover:text-cream'
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}
