import { useState, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { listVideos, getVideo } from '../api/videos'
import { getTodayRecommendations, getTodayHero } from '../api/recommendations'
import { listWatchHistory } from '../api/watchHistory'
import type { VideoWithTags, VideoDetail, RecommendationItem, WatchHistoryItem } from '../types'
import AppShell, { Container } from '../components/AppShell'
import BrowseHero from '../components/BrowseHero'
import MediaRail from '../components/MediaRail'
import ContinueCard from '../components/ContinueCard'
import RecommendationCard from '../components/RecommendationCard'
import MobileTopBar from '../components/MobileTopBar'
import MobileRankList from '../components/MobileRankList'
import TagFilterBar from '../components/TagFilterBar'
import VideoCard from '../components/VideoCard'
import Pagination from '../components/Pagination'
import Skeleton from '../components/Skeleton'
import ErrorBanner from '../components/ErrorBanner'
import { useLibraryParams } from '../hooks/useLibraryParams'
import { usePagedList } from '../hooks/usePagedList'
import type { LibrarySortBy } from '../lib/libraryParams'

const SORT_OPTIONS: { value: LibrarySortBy; label: string }[] = [
  { value: 'created_at', label: '最新' },
  { value: 'title', label: '標題' },
  { value: 'duration_seconds', label: '時長' },
  { value: 'file_size_bytes', label: '大小' },
]

export default function BrowsePage() {
  const params = useLibraryParams()
  const { page, pageSize, sortBy, sortOrder, query, tagIds, tagIdsParam } = params
  const location = useLocation()
  // Retrying after an error also refreshes the rails.
  const [railsKey, setRailsKey] = useState(0)
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([])
  const [continueWatching, setContinueWatching] = useState<WatchHistoryItem[]>([])
  // The Hero is the day's one featured Video (fixed for the day, unlike the
  // 為你推薦 rail), fetched in full for its Tags and description.
  const [heroDetail, setHeroDetail] = useState<VideoDetail | null>(null)

  const { filter } = params
  const list = usePagedList<VideoWithTags>({
    load: (p) => listVideos({ ...filter, page: p }),
    page, pageSize, setPage: params.setPage,
    key: JSON.stringify(filter),
  })
  const { items: videos, total, totalPages } = list
  const isHome = !query && tagIds.length === 0
  const heroVideo = isHome && page === 1 ? heroDetail : null
  const recLabel = recommendations[0]?.is_fallback ? '為你推薦' : '今日推薦'
  // The desktop rail leaves out the Hero's Video; the mobile ranking (which
  // has no Hero) keeps every item.
  const railRecommendations = heroVideo
    ? recommendations.filter((rec) => rec.video_id !== heroVideo.id)
    : recommendations

  // Browse rails (recommendations + continue watching) only on the home view.
  // location.key changes on every navigation to "/" — including clicking the
  // Vaultflix logo / 首頁 while already on home — so the rails refresh each time.
  useEffect(() => {
    if (query) return
    let cancelled = false
    getTodayRecommendations()
      .then((items) => !cancelled && setRecommendations(items))
      .catch((err) => console.warn('failed to load recommendations', err))
    getTodayHero()
      .then(async (hero) => {
        const detail = hero ? await getVideo(hero.video_id) : null
        if (!cancelled) setHeroDetail(detail)
      })
      .catch((err) => console.warn('failed to load hero', err))
    listWatchHistory(1, 12)
      .then((res) => {
        if (cancelled) return
        setContinueWatching(res.data.filter((h) => !h.completed && h.progress_seconds > 0))
      })
      .catch((err) => console.warn('failed to load watch history', err))
    return () => {
      cancelled = true
    }
  }, [query, railsKey, location.key])

  return (
    <AppShell>
      {/* Desktop full-bleed hero; mobile uses the magazine layout below */}
      {heroVideo && (
        <div className="hidden md:block">
          <BrowseHero video={heroVideo} />
        </div>
      )}

      <Container className="py-8">
        {isHome && page === 1 && <MobileTopBar />}

        {!query && continueWatching.length > 0 && (
          <div className="mt-6 md:mt-0">
            <MediaRail title="繼續觀看">
              {continueWatching.map((item) => (
                <ContinueCard key={item.id} item={item} />
              ))}
            </MediaRail>
          </div>
        )}

        {!query && recommendations.length > 0 && (
          <>
            {/* Desktop: horizontal rail */}
            {railRecommendations.length > 0 && (
              <div className="hidden md:block">
                <MediaRail title={recLabel}>
                  {railRecommendations.map((rec) => (
                    <RecommendationCard key={rec.id} rec={rec} />
                  ))}
                </MediaRail>
              </div>
            )}
            {/* Mobile (variant B): numbered editorial ranking */}
            <section className="mb-9 md:hidden">
              <h2 className="mb-4 font-display text-[34px] font-extrabold leading-none tracking-tight text-cream">
                {recLabel}
              </h2>
              <MobileRankList items={recommendations} />
            </section>
          </>
        )}

        {/* Library / search results */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold tracking-tight text-cream">
            {query ? `「${query}」的結果` : '片庫'}
            {total > 0 && <span className="ml-2 font-mono text-sm text-faint">{total}</span>}
          </h2>
          {!query && (
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => params.setSort({ by: opt.value })}
                    className={`shrink-0 rounded-pill border px-3 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? 'border-accent/50 bg-accent/15 text-accent'
                        : 'border-border bg-surface text-muted hover:text-cream'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
              <button
                onClick={() => params.setSort({ order: sortOrder === 'asc' ? 'desc' : 'asc' })}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border border-border bg-surface text-muted transition-colors hover:text-cream"
                title={sortOrder === 'asc' ? '升序' : '降序'}
              >
                {sortOrder === 'asc' ? '↑' : '↓'}
              </button>
            </div>
          )}
        </div>

        {!query && (
          <div className="mb-6">
            <TagFilterBar
              selectedTagIds={tagIds}
              onTagsChange={params.setTagIds}
            />
          </div>
        )}

        {list.status === 'loading' ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="aspect-[16/10]" />
                <Skeleton className="mt-2.5 h-4 w-3/4 rounded" />
                <Skeleton className="mt-2 h-3 w-1/2 rounded" />
              </div>
            ))}
          </div>
        ) : list.status === 'error' ? (
          <ErrorBanner
            message="無法載入影片，請確認服務是否正常運作"
            onRetry={() => { list.retry(); setRailsKey((k) => k + 1) }}
          />
        ) : videos.length === 0 ? (
          <div className="py-20 text-center text-muted">
            {query || tagIdsParam ? '沒有符合條件的影片' : '尚無影片'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </div>
        )}

        <Pagination page={page} totalPages={totalPages} onPageChange={params.setPage} />
      </Container>
    </AppShell>
  )
}
