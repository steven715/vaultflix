import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import PlayerPage from './PlayerPage'
import * as videosApi from '../api/videos'
import * as recommendationsApi from '../api/recommendations'
import * as telemetryApi from '../api/telemetry'

vi.mock('../api/videos')
vi.mock('../api/recommendations')
vi.mock('../api/telemetry')

// Mock contexts used by AppShell/PlayerPage
vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }),
}))

// jsdom cannot create the player's text track, so what the page hands the
// player is read from this stand-in. The real track is checked in a browser.
vi.mock('../components/player/StoryboardTrack', () => ({
  default: ({ storyboard, durationSeconds }: { storyboard: { frame_count: number }; durationSeconds: number }) => (
    <div data-testid="storyboard-track" data-frames={storyboard.frame_count} data-duration={durationSeconds} />
  ),
}))

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'steven', role: 'admin' }, logout: vi.fn() }),
}))

const base = {
  id: 'v1',
  title: 'T',
  description: '',
  tags: [],
  resolution: '1920x1080',
  duration_seconds: 10,
  file_size_bytes: 1,
  created_at: '2026-06-30T00:00:00Z',
  updated_at: '2026-06-30T00:00:00Z',
  stream_url: '/api/videos/v1/stream',
  is_favorited: false,
  progress_seconds: 0,
  thumbnail_key: '',
  preview_key: '',
  mime_type: 'video/mp4',
  original_filename: 'T.mp4',
  thumbnail_url: '',
}

function renderPlayer() {
  return render(
    <MemoryRouter initialEntries={['/watch/v1']}>
      <Routes>
        <Route path="/watch/:id" element={<PlayerPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

// The APIs every PlayerPage render calls (mocks reset between tests).
beforeEach(() => {
  vi.mocked(videosApi.getStreamToken).mockResolvedValue({ token: 'tok', expires_in: 60 })
  vi.mocked(videosApi.listVideos).mockResolvedValue({
    data: [],
    total: 0,
    page: 1,
    page_size: 12,
  } as never)
  vi.mocked(recommendationsApi.getTodayRecommendations).mockResolvedValue([
    { id: 'r1', video_id: 'rv1', title: 'Rec One', thumbnail_url: '', duration_seconds: 60, resolution: '1920x1080', file_size_bytes: 1, sort_order: 1, is_fallback: false },
    { id: 'r2', video_id: 'rv2', title: 'Rec Two', thumbnail_url: '', duration_seconds: 60, resolution: '1920x1080', file_size_bytes: 1, sort_order: 2, is_fallback: false },
    { id: 'r3', video_id: 'rv3', title: 'Rec Three', thumbnail_url: '', duration_seconds: 60, resolution: '1920x1080', file_size_bytes: 1, sort_order: 3, is_fallback: false },
    { id: 'r4', video_id: 'rv4', title: 'Rec Four', thumbnail_url: '', duration_seconds: 60, resolution: '1920x1080', file_size_bytes: 1, sort_order: 4, is_fallback: false },
    { id: 'r5', video_id: 'rv5', title: 'Rec Five', thumbnail_url: '', duration_seconds: 60, resolution: '1920x1080', file_size_bytes: 1, sort_order: 5, is_fallback: false },
  ] as never)
})

// The Playback Session (and the Stream Source) attach their media listeners in
// an effect, which may not have run yet when the first render's text appears.
// Both start in the same commit, so a stream-token request proves the session
// is listening — wait for that before firing media events.
async function sessionListening() {
  await waitFor(() => expect(videosApi.getStreamToken).toHaveBeenCalled())
}

describe('PlayerPage play_mode', () => {
  // jsdom has neither MSE nor native HLS, so the HLS stream fails right after
  // it starts; requesting the stream token is the proof it was started.
  it('starts a stream for transcode videos instead of showing a notice', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'transcode' } as never)
    renderPlayer()
    await sessionListening()
    expect(videosApi.getStreamToken).toHaveBeenCalledWith('v1')
    expect(screen.queryByText(/尚未支援|Phase 2/)).not.toBeInTheDocument()
  })

  it('recovers from a stream failure when moving on to another video', async () => {
    vi.mocked(videosApi.getVideo).mockImplementation(async (id: string) => ({ ...base, id, play_mode: 'direct' }) as never)
    vi.mocked(videosApi.getStreamToken)
      .mockRejectedValueOnce(new Error('403'))
      .mockResolvedValue({ token: 'tok', expires_in: 60 })
    function Nav() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/watch/v2')}>go v2</button>
    }
    const { container } = render(
      <MemoryRouter initialEntries={['/watch/v1']}>
        <Nav />
        <Routes>
          <Route path="/watch/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('無法載入影片')).toBeInTheDocument()

    fireEvent.click(screen.getByText('go v2'))

    await waitFor(() => expect(container.querySelector('video')).toBeTruthy())
    expect(screen.queryByText('無法載入影片')).toBeNull()
    await waitFor(() => expect(videosApi.getStreamToken).toHaveBeenLastCalledWith('v2'))
  })

  it('shows the Stream Source failure as the page error', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)
    vi.mocked(videosApi.getStreamToken).mockRejectedValue(new Error('403'))
    renderPlayer()
    expect(await screen.findByText('無法載入影片')).toBeInTheDocument()
  })

  it('does not count a forward seek as watch time (heartbeat delta excludes the jump)', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({
      ...base,
      play_mode: 'direct',
      duration_seconds: 6000,
    } as never)
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 200 }))

    const { container, unmount } = renderPlayer()
    await screen.findByRole('heading', { name: 'T' })
    await sessionListening()
    const el = container.querySelector('video') as HTMLVideoElement
    expect(el).toBeTruthy()

    // Stub currentTime so we can drive playback/seek positions.
    let ct = 0
    Object.defineProperty(el, 'currentTime', {
      get: () => ct,
      set: (v: number) => {
        ct = v
      },
      configurable: true,
    })

    // Play 0 → 10s (10 real seconds of watch time), then scrub forward to 5000s.
    fireEvent.loadedMetadata(el)
    ct = 10
    fireEvent.timeUpdate(el)
    ct = 5000
    fireEvent.seeking(el)
    fireEvent.timeUpdate(el)

    // Unmount flushes the accumulated heartbeat delta via the beacon path.
    unmount()

    const hb = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes('/watch-sessions/heartbeat'),
    )
    expect(hb).toBeTruthy()
    const body = JSON.parse((hb![1] as RequestInit).body as string)
    // Only the 10 real seconds count; the 4990s forward jump contributes 0.
    // Without the onSeeking resync this would be 10 + min(4990, 22) = 32.
    expect(body.played_delta).toBe(10)

    fetchSpy.mockRestore()
  })

  // On main the unmount cleanup read videoRef.current, which React had already
  // cleared, so leaving the page never sent the final Watch Progress.
  it('sends the final Watch Progress and position when leaving the page', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct', duration_seconds: 6000 } as never)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    const { container, unmount } = renderPlayer()
    await screen.findByRole('heading', { name: 'T' })
    await sessionListening()
    const el = container.querySelector('video') as HTMLVideoElement
    let ct = 0
    Object.defineProperty(el, 'currentTime', { get: () => ct, set: (v: number) => { ct = v }, configurable: true })

    ct = 12
    fireEvent.timeUpdate(el)
    ct = 300
    fireEvent.seeking(el)
    unmount()

    const bodyOf = (path: string) => {
      const call = fetchSpy.mock.calls.find(([url]) => String(url).endsWith(path))
      return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined
    }
    expect(bodyOf('/watch-history')).toEqual({ video_id: 'v1', progress_seconds: 300 })
    expect(bodyOf('/watch-sessions/heartbeat')).toMatchObject({ position_seconds: 300 })
    fetchSpy.mockRestore()
  })

  it('sends the final Watch Progress when the tab is closed (pagehide, no unmount)', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct', duration_seconds: 6000 } as never)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    const { container, unmount } = renderPlayer()
    await screen.findByRole('heading', { name: 'T' })
    await sessionListening()
    const el = container.querySelector('video') as HTMLVideoElement
    let ct = 0
    Object.defineProperty(el, 'currentTime', { get: () => ct, set: (v: number) => { ct = v }, configurable: true })

    ct = 120
    fireEvent.seeking(el)
    window.dispatchEvent(new Event('pagehide'))

    const progress = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/watch-history'))
    expect(progress && JSON.parse((progress[1] as RequestInit).body as string)).toEqual({ video_id: 'v1', progress_seconds: 120 })
    unmount()
    fetchSpy.mockRestore()
  })

  it('returns to the library (not the previous player page) when clicking 返回片庫', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({
      ...base,
      play_mode: 'direct',
    } as never)

    // Simulate history: library → video v0 → video v1 (current).
    render(
      <MemoryRouter initialEntries={['/', '/watch/v0', '/watch/v1']} initialIndex={2}>
        <Routes>
          <Route path="/" element={<div>片庫首頁</div>} />
          <Route path="/watch/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )

    const backButton = await screen.findByRole('button', { name: /返回片庫/ })
    await userEvent.click(backButton)

    // Must land on the library, not back on the previous player page (v0).
    expect(await screen.findByText('片庫首頁')).toBeInTheDocument()
  })

  it('shows at most 5 up-next videos, excluding the current one', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)
    // 7 items: item 0 is v1 (current, will be excluded), items 1–6 are u1..u6 (candidates).
    // After filtering v1, 6 candidates remain; slice(0, 5) must drop the 6th.
    const many = Array.from({ length: 7 }, (_, i) => ({
      id: i === 0 ? 'v1' : `u${i}`, // v1 is the current video → must be excluded
      title: `Up ${i}`,
      tags: [],
      resolution: '1920x1080',
      duration_seconds: 10,
      thumbnail_url: '',
    }))
    vi.mocked(videosApi.listVideos).mockResolvedValue({
      data: many,
      total: 7,
      page: 1,
      page_size: 6,
    } as never)

    renderPlayer()

    // Current video v1 excluded; the remaining 5 (u1..u5) all render.
    // The 6th candidate (u6) must NOT render, proving the 5-cap.
    expect(await screen.findByText('Up 5')).toBeInTheDocument()
    expect(screen.getByText('Up 1')).toBeInTheDocument()
    expect(screen.queryByText('Up 0')).not.toBeInTheDocument() // v1 excluded
    expect(screen.queryByText('Up 6')).not.toBeInTheDocument() // 6th candidate trimmed by slice(0, 5)

    // Up-next must request a RANDOM sample (not "newest") so the list differs on
    // each video, and page_size 6 so 5 remain after excluding the current video.
    expect(videosApi.listVideos).toHaveBeenCalledWith(
      expect.objectContaining({ page_size: 6, sort_by: 'random' }),
    )
  })

  it('renders the 今日推薦 block above 接著看 with recommendation items', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)
    renderPlayer()
    const recHeading = await screen.findByText('今日推薦')
    expect(recHeading).toBeInTheDocument()
    expect(await screen.findByText('Rec One')).toBeInTheDocument()
    expect(screen.getByText('Rec Five')).toBeInTheDocument()

    // 今日推薦 must come before 接著看 in document order.
    const upNextHeading = screen.getByText('接著看')
    expect(recHeading.compareDocumentPosition(upNextHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('refetches recommendations on navigation to another video (new location.key)', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)

    // A tiny harness that lets the test navigate to a new :id at runtime.
    function Nav() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/watch/v2')}>go v2</button>
    }
    render(
      <MemoryRouter initialEntries={['/watch/v1']}>
        <Nav />
        <Routes>
          <Route path="/watch/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByText('今日推薦')
    const before = vi.mocked(recommendationsApi.getTodayRecommendations).mock.calls.length
    await userEvent.click(screen.getByText('go v2'))
    await screen.findByText('今日推薦')
    expect(vi.mocked(recommendationsApi.getTodayRecommendations).mock.calls.length).toBeGreaterThan(before)
  })

  it('refetches recommendations when re-navigating to the SAME video id (location.key changes, id does not)', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)

    // A tiny harness that navigates to the SAME :id at runtime, which still pushes
    // a new history entry (new location.key) even though useParams().id stays 'v1'.
    function Nav() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/watch/v1')}>go v1 again</button>
    }
    render(
      <MemoryRouter initialEntries={['/watch/v1']}>
        <Nav />
        <Routes>
          <Route path="/watch/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await screen.findByText('今日推薦')
    const before = vi.mocked(recommendationsApi.getTodayRecommendations).mock.calls.length
    await userEvent.click(screen.getByText('go v1 again'))
    await screen.findByText('今日推薦')
    expect(vi.mocked(recommendationsApi.getTodayRecommendations).mock.calls.length).toBeGreaterThan(before)
  })
})

describe('PlayerPage telemetry', () => {
  beforeEach(() => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({
      ...base,
      play_mode: 'direct',
    } as never)
  })

  afterEach(() => {
    // Restore real timers even if the test fails before reaching the end, so
    // fake timers never leak into other tests in this file.
    vi.useRealTimers()
  })

  it('sends a telemetry beacon on unmount after some playback', async () => {
    // Fake timers so the usePlaybackStats publish tick is driven explicitly
    // rather than raced against the real interval. shouldAdvanceTime keeps the
    // mocked clock progressing with real time so the awaited data load below
    // (getVideo/getStreamToken + findByText's DOM-driven wait) still resolves.
    //
    // Correctness must NOT depend on how much wall-clock that load happens to
    // burn: every tick this test relies on is forced explicitly below.
    vi.useFakeTimers({ shouldAdvanceTime: true })

    const { unmount } = renderPlayer()
    // Let the video load and the stats hook mount.
    await screen.findByRole('heading', { name: 'T' })

    const videoEl = document.querySelector('video') as HTMLVideoElement
    // Simulate first frame + playing so the session has measurable data.
    Object.defineProperty(videoEl, 'currentTime', { value: 5, configurable: true })

    // usePlaybackStats binds its <video> listeners INSIDE the publish tick, not
    // in the effect body: streamPath turns non-null one render before the
    // element mounts, so the effect's own immediate publish() still sees a null
    // videoRef and binds nothing (see src/hooks/usePlaybackStats.ts).
    //
    // So a tick has to run before `play` fires, or onPlay is never called,
    // playStartRef stays null, the tick below records no ttff, and the unmount
    // beacon is suppressed by its `ttffMs == null && watchedMs <= 0` guard.
    // Leaving this to whether the awaited load above happened to burn 500ms of
    // wall clock is what made this test flaky — force the tick instead.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })

    fireEvent.play(videoEl)
    fireEvent.playing(videoEl)

    // Second tick: playStartRef is set and currentTime > 0, so this is the tick
    // that actually records ttff (the hook computes it on the interval, never
    // on the play/playing events themselves).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })

    unmount()

    expect(telemetryApi.sendPlaybackTelemetryBeacon).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(telemetryApi.sendPlaybackTelemetryBeacon).mock.calls[0][0]
    expect(payload.video_id).toBe('v1')
    expect(payload.play_mode).toBe('direct')
    expect(typeof payload.session_id).toBe('string')
  })
})

describe('PlayerPage keyboard shortcuts', () => {
  async function renderWithPlaySpy() {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    renderPlayer()
    await sessionListening()
    return play
  }

  it('toggles playback with space when nothing is focused', async () => {
    const play = await renderWithPlaySpy()
    fireEvent.keyDown(document.body, { key: ' ' })
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('leaves space to a focused button', async () => {
    const play = await renderWithPlaySpy()
    fireEvent.keyDown(screen.getByRole('button', { name: '收藏' }), { key: ' ' })
    expect(play).not.toHaveBeenCalled()
  })

  it('toggles playback once when the player itself handles space', async () => {
    const play = await renderWithPlaySpy()
    const player = document.querySelector('[data-preset="video"]')!
    // "k" is a shortcut only the player has: once it plays, the player's own
    // key handling is attached.
    await waitFor(() => {
      fireEvent.keyDown(player, { key: 'k', code: 'KeyK' })
      expect(play).toHaveBeenCalled()
    })
    play.mockClear()

    fireEvent.keyDown(player, { key: ' ', code: 'Space' })
    await act(async () => {})
    expect(play).toHaveBeenCalledTimes(1)
  })
})

describe('PlayerPage moving on to the next video', () => {
  const second = { id: 'v2', title: 'Second film', tags: [], resolution: '1920x1080', duration_seconds: 10, thumbnail_url: '' }

  function renderAt(entry: string | { pathname: string; state: unknown }) {
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/videos/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    localStorage.clear()
    vi.mocked(videosApi.getVideo).mockImplementation(
      async (id) => ({ ...base, id, title: id === 'v2' ? 'Second film' : 'T', play_mode: 'direct' }) as never,
    )
    vi.mocked(videosApi.listVideos).mockResolvedValue({ data: [second], total: 1, page: 1, page_size: 6 } as never)
  })

  // The end screen listens on the video from an effect: fire `ended` until it shows.
  async function endVideo() {
    await screen.findByRole('link', { name: /Second film/ })
    const video = document.querySelector('video')!
    await waitFor(() => {
      fireEvent.ended(video)
      expect(screen.getByRole('button', { name: '立即播放' })).toBeInTheDocument()
    })
    return video
  }

  it('plays the first Up Next video after the end, and starts it without a click', async () => {
    renderAt('/videos/v1')
    const video = await endVideo()
    expect(video.autoplay).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: '立即播放' }))

    expect(await screen.findByRole('heading', { name: 'Second film' })).toBeInTheDocument()
    expect(videosApi.getVideo).toHaveBeenLastCalledWith('v2')
    expect(document.querySelector('video')!.autoplay).toBe(true)
  })

  it('does not start by itself when coming back to a video first reached that way', async () => {
    // The history entry keeps its state; landing on it again is not a move forward.
    renderAt({ pathname: '/videos/v2', state: { autoplay: true } })
    await screen.findByRole('heading', { name: 'Second film' })
    expect(document.querySelector('video')!.autoplay).toBe(false)
  })

  it('remembers that moving on by itself is switched off', async () => {
    const first = renderAt('/videos/v1')
    await userEvent.click(await screen.findByRole('switch', { name: '自動連播' }))
    first.unmount()

    renderAt('/videos/v1')
    expect(await screen.findByRole('switch', { name: '自動連播' })).toHaveAttribute('aria-checked', 'false')
    await endVideo()
    expect(screen.queryByText(/秒後播放下一部/)).not.toBeInTheDocument()
  })

  it('offers theater mode only on a page wide enough for a side column', async () => {
    renderAt('/videos/v1')
    await screen.findByRole('heading', { name: 'T' })
    expect(screen.queryByRole('button', { name: '劇院模式' })).not.toBeInTheDocument()
  })

  it('remembers theater mode and keeps the same video element when toggling it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const first = renderAt('/videos/v1')
    await screen.findByRole('heading', { name: 'T' })
    const video = document.querySelector('video')
    await userEvent.click(screen.getByRole('button', { name: '劇院模式' }))
    expect(screen.getByRole('button', { name: '預設檢視' })).toBeInTheDocument()
    expect(document.querySelector('video')).toBe(video)
    first.unmount()

    renderAt('/videos/v1')
    await screen.findByRole('heading', { name: 'T' })
    expect(screen.getByRole('button', { name: '預設檢視' })).toBeInTheDocument()
  })
})

describe('PlayerPage Storyboard', () => {
  const storyboard = (frames: number) => ({
    interval_seconds: 10,
    frame_width: 160,
    frame_height: 90,
    columns: 10,
    rows: 10,
    frame_count: frames,
    sprite_urls: ['/minio/sprite-0.jpg'],
  })

  it("gives the player the Video's Storyboard and its length", async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({
      ...base,
      play_mode: 'direct',
      duration_seconds: 120,
      storyboard: storyboard(12),
    } as never)
    renderPlayer()
    const track = await screen.findByTestId('storyboard-track')
    expect(track).toHaveAttribute('data-frames', '12')
    expect(track).toHaveAttribute('data-duration', '120')
  })

  it('plays a Video that has no Storyboard without one', async () => {
    vi.mocked(videosApi.getVideo).mockResolvedValue({ ...base, play_mode: 'direct' } as never)
    const { container } = renderPlayer()
    await screen.findByRole('heading', { name: 'T' })
    expect(container.querySelector('video')).toBeTruthy()
    expect(screen.queryByTestId('storyboard-track')).not.toBeInTheDocument()
  })

  it("never shows the previous Video's Storyboard on the next one", async () => {
    let arrive: (video: unknown) => void = () => {}
    vi.mocked(videosApi.getVideo).mockImplementation((id: string) =>
      id === 'v1'
        ? Promise.resolve({ ...base, play_mode: 'direct', storyboard: storyboard(12) } as never)
        : new Promise((resolve) => {
            arrive = resolve as (video: unknown) => void
          }),
    )
    function Nav() {
      const navigate = useNavigate()
      return <button onClick={() => navigate('/watch/v2')}>go v2</button>
    }
    render(
      <MemoryRouter initialEntries={['/watch/v1']}>
        <Nav />
        <Routes>
          <Route path="/watch/:id" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByTestId('storyboard-track')

    fireEvent.click(screen.getByText('go v2'))
    await waitFor(() => expect(videosApi.getVideo).toHaveBeenLastCalledWith('v2'))
    expect(screen.queryByTestId('storyboard-track')).not.toBeInTheDocument()

    await act(async () => {
      arrive({ ...base, id: 'v2', play_mode: 'direct', storyboard: storyboard(30) })
    })
    expect(await screen.findByTestId('storyboard-track')).toHaveAttribute('data-frames', '30')
  })
})
