import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithRouter } from '../test/renderWithRouter'
import { listVideos, getVideo } from '../api/videos'
import { getTodayRecommendations, getTodayHero } from '../api/recommendations'
import type { RecommendationItem } from '../types'
import BrowsePage from './BrowsePage'

vi.mock('../api/videos', () => ({ listVideos: vi.fn(), getVideo: vi.fn() }))
vi.mock('../api/recommendations', () => ({
  getTodayRecommendations: vi.fn(() => Promise.resolve([])),
  getTodayHero: vi.fn(() => Promise.resolve(null)),
}))
vi.mock('../api/watchHistory', () => ({ listWatchHistory: vi.fn(() => Promise.resolve({ data: [], total: 0, page: 1, page_size: 12 })) }))
vi.mock('../api/tags', () => ({ listTags: vi.fn(() => Promise.resolve([])) }))
vi.mock('../contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'steven', role: 'viewer' }, isAdmin: false, logout: vi.fn() }),
}))

const video = (id: string, title: string) => ({
  id, title, description: '', duration_seconds: 600, file_size_bytes: 1024, resolution: '1080p', original_filename: `${id}.mp4`,
  tags: [], thumbnail_key: '', preview_key: '', mime_type: '', created_at: '2026-01-01T00:00:00Z', updated_at: '',
})

describe('BrowsePage', () => {
  beforeEach(() => vi.clearAllMocks())

  // A stale ?page= (an old bookmark, a shrunk Library) shows the last page, not an empty list.
  it('moves a page past the end to the last page', async () => {
    vi.mocked(listVideos).mockImplementation(async (p) => ({
      data: p.page === 1 ? [video('v1', '片A')] : [], total: 5, page: p.page ?? 1, page_size: 20,
    }) as never)
    renderWithRouter(<BrowsePage />, { route: '/?q=a&page=9' })

    await waitFor(() => expect(listVideos).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })))
    expect((await screen.findAllByText('片A')).length).toBeGreaterThan(0)
  })

  it('says the Library failed to load, and retries', async () => {
    vi.mocked(listVideos)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ data: [video('v1', '片A')], total: 1, page: 1, page_size: 20 } as never)
    renderWithRouter(<BrowsePage />, { route: '/?q=a' })

    fireEvent.click(await screen.findByText('重試'))

    expect(await screen.findAllByText('片A')).not.toHaveLength(0)
  })

  describe('Hero', () => {
    const rec = (videoId: string, title: string, isFallback: boolean): RecommendationItem => ({
      id: `rec-${videoId}`, video_id: videoId, title, duration_seconds: 600, resolution: '1080p',
      file_size_bytes: 1024, sort_order: 1, is_fallback: isFallback,
    })
    const detail = (id: string, title: string) => ({
      ...video(id, title), stream_url: '', thumbnail_url: '', is_favorited: false, progress_seconds: 0, play_mode: 'direct' as const,
    })

    beforeEach(() => {
      vi.mocked(listVideos).mockResolvedValue({ data: [video('v-new', '最新匯入')], total: 1, page: 1, page_size: 20 } as never)
      vi.mocked(getVideo).mockImplementation(async (id) => detail(id, id === 'h1' ? '今日那部' : id))
    })

    // The Hero is the day's one featured Video, not the newest import.
    it('features today\'s Hero under 今日推薦', async () => {
      vi.mocked(getTodayHero).mockResolvedValue(rec('h1', '今日那部', true))
      vi.mocked(getTodayRecommendations).mockResolvedValue([rec('r1', '隨機一', true)])
      renderWithRouter(<BrowsePage />, { route: '/' })

      const heading = await screen.findByRole('heading', { level: 1, name: '今日那部' })
      expect(getVideo).toHaveBeenCalledWith('h1')
      expect(within(heading.closest('section')!).getByText('今日推薦')).toBeInTheDocument()
      // The newest import stays in the Library grid instead of being lifted out.
      expect(screen.getAllByText('最新匯入').length).toBeGreaterThan(0)
    })

    // The 為你推薦 rail is drawn again each load and may draw the Hero's Video.
    it('leaves the Hero out of the recommendation rail', async () => {
      vi.mocked(getTodayHero).mockResolvedValue(rec('h1', '今日那部', true))
      vi.mocked(getTodayRecommendations).mockResolvedValue([rec('h1', '今日那部', true), rec('r2', '隨機二', true)])
      renderWithRouter(<BrowsePage />, { route: '/' })

      await screen.findByRole('heading', { level: 1, name: '今日那部' })
      // The first 為你推薦 h2 is the desktop rail (the mobile ranking follows it).
      const rail = (await screen.findAllByRole('heading', { level: 2, name: '為你推薦' }))[0].closest('section')!
      expect(within(rail).queryByRole('heading', { level: 3, name: '今日那部' })).not.toBeInTheDocument()
      expect(within(rail).getByRole('heading', { level: 3, name: '隨機二' })).toBeInTheDocument()
    })

    it('shows no Hero when there is nothing to recommend', async () => {
      vi.mocked(getTodayHero).mockResolvedValue(null)
      renderWithRouter(<BrowsePage />, { route: '/' })

      expect((await screen.findAllByText('最新匯入')).length).toBeGreaterThan(0)
      expect(screen.queryByText('今日推薦')).not.toBeInTheDocument()
      expect(getVideo).not.toHaveBeenCalled()
    })
  })
})
