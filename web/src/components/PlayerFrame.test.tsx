import { createRef } from 'react'
import type { ComponentProps } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import PlayerFrame from './PlayerFrame'

const RATE_KEY = 'vaultflix-playback-rate'

type FrameProps = Omit<ComponentProps<typeof PlayerFrame>, 'videoRef'>

function renderFrame(props: FrameProps = {}) {
  const videoRef = createRef<HTMLVideoElement>()
  const { rerender } = render(<PlayerFrame videoRef={videoRef} {...props} />)
  const video = videoRef.current!
  const player = document.querySelector<HTMLElement>('[data-preset="video"]')!
  const update = (next: FrameProps) => rerender(<PlayerFrame videoRef={videoRef} {...next} />)
  return { video, player, update }
}

// jsdom never plays: say so on the element itself.
function markPlaying(video: HTMLVideoElement) {
  Object.defineProperty(video, 'paused', { value: false, configurable: true })
}

// jsdom has no PointerEvent: build one from a MouseEvent.
function pointer(type: 'pointerdown' | 'pointerup', target: Element | Window, pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, button: 0 })
  Object.assign(event, { isPrimary: pointerId === 1, pointerType: 'touch', pointerId })
  fireEvent(target, event)
}

function press(target: Element) {
  pointer('pointerdown', target)
}

function hold(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

// After a press that must not speed up: a real hold on the picture still does,
// so the first assertion did not pass just because nothing was listening.
function expectHoldWorks(video: HTMLVideoElement) {
  pointer('pointerup', window)
  press(video)
  hold(500)
  expect(video.playbackRate).toBe(2)
  pointer('pointerup', window)
  expect(video.playbackRate).toBe(1)
}

// The countdown arms its next second from an effect: one second per act.
function seconds(n: number) {
  for (let i = 0; i < n; i++) hold(1000)
}

beforeEach(() => localStorage.clear())

describe('PlayerFrame preferences', () => {
  it('restores the remembered playback speed and volume when metadata loads', () => {
    localStorage.setItem(RATE_KEY, '1.5')
    localStorage.setItem('vaultflix-volume', '0.3')
    const { video } = renderFrame()

    fireEvent.loadedMetadata(video)

    expect(video.playbackRate).toBe(1.5)
    expect(video.volume).toBe(0.3)
  })

  it('remembers a playback speed the viewer picks', () => {
    const { video } = renderFrame()
    act(() => {
      video.playbackRate = 1.25
    })
    fireEvent.rateChange(video)
    expect(localStorage.getItem(RATE_KEY)).toBe('1.25')
  })
})

describe('PlayerFrame press and hold', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('plays at 2x while the picture is held and returns to the speed before', () => {
    const { video } = renderFrame()
    markPlaying(video)
    act(() => {
      video.playbackRate = 1.5
    })
    fireEvent.rateChange(video)

    press(video)
    hold(499)
    expect(video.playbackRate).toBe(1.5)
    hold(1)
    expect(video.playbackRate).toBe(2)
    expect(screen.getByText('2x 快轉中')).toBeInTheDocument()
    // The temporary speed is not the one to remember.
    fireEvent.rateChange(video)
    expect(localStorage.getItem(RATE_KEY)).toBe('1.5')

    pointer('pointerup', window)
    expect(video.playbackRate).toBe(1.5)
    fireEvent.rateChange(video)
    expect(localStorage.getItem(RATE_KEY)).toBe('1.5')
  })

  it('does nothing on a short press', () => {
    const { video } = renderFrame()
    markPlaying(video)

    press(video)
    hold(200)
    pointer('pointerup', window)
    hold(1000)

    expect(video.playbackRate).toBe(1)
    expectHoldWorks(video)
  })

  it('leaves a held control alone', () => {
    const { video, player } = renderFrame()
    markPlaying(video)

    press(player.querySelector('button')!)
    hold(1000)

    expect(video.playbackRate).toBe(1)
    expectHoldWorks(video)
  })

  it('leaves a press on the progress bar alone, also off its thumb', () => {
    const { video, player } = renderFrame()
    markPlaying(video)

    press(player.querySelector('[role="slider"]')!.parentElement!)
    hold(1000)

    expect(video.playbackRate).toBe(1)
    expectHoldWorks(video)
  })

  it('ends when the video pauses, before the release', () => {
    const { video } = renderFrame()
    markPlaying(video)
    press(video)
    hold(500)
    expect(video.playbackRate).toBe(2)

    fireEvent.pause(video)

    expect(video.playbackRate).toBe(1)
    expect(screen.queryByText('2x 快轉中')).not.toBeInTheDocument()
  })

  it('keeps a speed the viewer picks during the hold', () => {
    const { video } = renderFrame()
    markPlaying(video)
    press(video)
    hold(500)

    act(() => {
      video.playbackRate = 1.75
    })
    fireEvent.rateChange(video)
    pointer('pointerup', window)

    expect(video.playbackRate).toBe(1.75)
    expect(localStorage.getItem(RATE_KEY)).toBe('1.75')
  })

  it('is not ended by another finger lifting', () => {
    const { video } = renderFrame()
    markPlaying(video)
    press(video)
    hold(500)

    pointer('pointerup', window, 2)
    expect(video.playbackRate).toBe(2)

    pointer('pointerup', window)
    expect(video.playbackRate).toBe(1)
  })

  it('does not speed up a paused video', () => {
    const { video } = renderFrame()

    press(video)
    hold(1000)

    expect(video.playbackRate).toBe(1)
    markPlaying(video)
    expectHoldWorks(video)
  })
})

describe('PlayerFrame media session', () => {
  type Handler = (details: { action: string; seekOffset?: number; seekTime?: number }) => void
  let handlers: Record<string, Handler | null>
  let session: { metadata: unknown; setActionHandler: (a: string, h: Handler | null) => void; setPositionState: () => void }

  beforeEach(() => {
    handlers = {}
    session = {
      metadata: null,
      setActionHandler: (action, handler) => {
        handlers[action] = handler
      },
      setPositionState: vi.fn(),
    }
    Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true })
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(init: object) {
          Object.assign(this, init)
        }
      },
    )
  })
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaSession')
    vi.unstubAllGlobals()
  })

  it('names what is playing and seeks 10 seconds from the lock screen', async () => {
    const { video } = renderFrame({ title: 'Evening film' })
    await waitFor(() => expect(handlers.seekforward).toBeTruthy())
    expect(session.metadata).toMatchObject({ title: 'Evening film' })

    video.currentTime = 30
    handlers.seekforward!({ action: 'seekforward' })
    expect(video.currentTime).toBe(40)
    handlers.seekbackward!({ action: 'seekbackward' })
    handlers.seekbackward!({ action: 'seekbackward', seekOffset: 25 })
    expect(video.currentTime).toBe(5)
    handlers.seekbackward!({ action: 'seekbackward' })
    expect(video.currentTime).toBe(0)
  })

  it('offers the next video on the lock screen only when one follows', async () => {
    const onPlay = vi.fn()
    renderFrame({ title: 'Evening film', next: { title: 'Second film', autoplayNext: true, onPlay } })
    await waitFor(() => expect(handlers.nexttrack).toBeTruthy())

    handlers.nexttrack!({ action: 'nexttrack' })

    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('does not offer a next video on the lock screen when nothing follows', async () => {
    renderFrame({ title: 'Evening film' })
    await waitFor(() => expect(handlers.play).toBeTruthy())
    expect(handlers.nexttrack).toBeUndefined()
  })

  it('hands the controls back when the player goes away', async () => {
    const videoRef = createRef<HTMLVideoElement>()
    const { unmount } = render(<PlayerFrame videoRef={videoRef} title="Evening film" />)
    await waitFor(() => expect(handlers.play).toBeTruthy())

    unmount()

    expect(handlers.play).toBeNull()
    expect(session.metadata).toBeNull()
  })
})

describe('PlayerFrame end of the video', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function renderEnded(next?: Partial<NonNullable<FrameProps['next']>>) {
    const onPlay = vi.fn()
    const frame = renderFrame(next && { next: { title: 'Second film', autoplayNext: true, onPlay, ...next } })
    fireEvent.ended(frame.video)
    return { ...frame, onPlay }
  }

  it('counts down and then moves on to the next video, once', () => {
    const { onPlay } = renderEnded({})
    expect(screen.getByText('8 秒後播放下一部')).toBeInTheDocument()
    expect(screen.getByText('Second film')).toBeInTheDocument()

    seconds(3)
    expect(screen.getByText('5 秒後播放下一部')).toBeInTheDocument()
    expect(onPlay).not.toHaveBeenCalled()

    seconds(5)
    expect(onPlay).toHaveBeenCalledTimes(1)
    seconds(5)
    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('stays on this video when the countdown is cancelled, and can still move on by hand', () => {
    const { onPlay } = renderEnded({})

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    seconds(20)
    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByText('接著看')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '立即播放' }))
    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('does not count down when moving on by itself is switched off', () => {
    const { onPlay } = renderEnded({ autoplayNext: false })

    seconds(20)

    expect(onPlay).not.toHaveBeenCalled()
    expect(screen.getByText('接著看')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '取消' })).not.toBeInTheDocument()
  })

  it('offers only a replay when nothing follows', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    renderEnded()

    expect(screen.queryByRole('button', { name: '立即播放' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重播' }))

    expect(play).toHaveBeenCalledTimes(1)
    play.mockRestore()
  })

  it('goes away as soon as the page is on another video, before that one loads', () => {
    const onPlay = vi.fn()
    const next = { title: 'Second film', autoplayNext: true, onPlay }
    const { video, update } = renderFrame({ videoId: 'v1', next })
    fireEvent.ended(video)
    seconds(7)

    // The viewer picked another video in the last second.
    update({ videoId: 'v9', next: { ...next, title: 'Third film' } })
    seconds(20)

    expect(screen.queryByText(/秒後播放下一部/)).not.toBeInTheDocument()
    expect(onPlay).not.toHaveBeenCalled()
  })

  it('moves on once even when the card outlives the countdown', () => {
    const onPlay = vi.fn()
    const next = { title: 'Second film', autoplayNext: true, onPlay }
    const { video, update } = renderFrame({ videoId: 'v1', next })
    fireEvent.ended(video)
    seconds(8)
    expect(onPlay).toHaveBeenCalledTimes(1)

    // Up Next is replaced while the card is still up.
    update({ videoId: 'v1' })
    update({ videoId: 'v1', next: { ...next, title: 'Third film' } })
    seconds(20)

    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it.each(['play', 'seeking', 'emptied'] as const)('goes away on %s, without moving on', (name) => {
    const { video, onPlay } = renderEnded({})

    fireEvent(video, new Event(name))
    seconds(20)

    expect(screen.queryByText(/秒後播放下一部/)).not.toBeInTheDocument()
    expect(onPlay).not.toHaveBeenCalled()
  })
})

describe('PlayerFrame next and theater controls', () => {
  it('moves on from the control bar and with Shift+N', async () => {
    const onPlay = vi.fn()
    renderFrame({ next: { title: 'Second film', autoplayNext: true, onPlay } })

    fireEvent.click(screen.getByRole('button', { name: '下一部' }))
    expect(onPlay).toHaveBeenCalledTimes(1)

    // The shortcut is registered from an effect: press until it answers, then
    // check that one press is one move.
    await waitFor(() => {
      fireEvent.keyDown(document.body, { key: 'N', code: 'KeyN', shiftKey: true })
      expect(onPlay.mock.calls.length).toBeGreaterThan(1)
    })
    onPlay.mockClear()
    fireEvent.keyDown(document.body, { key: 'N', code: 'KeyN', shiftKey: true })
    expect(onPlay).toHaveBeenCalledTimes(1)
    // A plain "n" is not the shortcut.
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' })
    expect(onPlay).toHaveBeenCalledTimes(1)
  })

  it('has no next button when nothing follows', () => {
    renderFrame()
    expect(screen.queryByRole('button', { name: '下一部' })).not.toBeInTheDocument()
  })

  it('toggles theater mode from the control bar and with T', async () => {
    const onToggle = vi.fn()
    renderFrame({ theater: { active: false, onToggle } })

    const button = screen.getByRole('button', { name: '劇院模式' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      fireEvent.keyDown(document.body, { key: 't', code: 'KeyT' })
      expect(onToggle.mock.calls.length).toBeGreaterThan(1)
    })
    onToggle.mockClear()
    fireEvent.keyDown(document.body, { key: 't', code: 'KeyT' })
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('has no theater button or T key when the page does not offer theater mode', () => {
    renderFrame()
    expect(screen.queryByRole('button', { name: '劇院模式' })).not.toBeInTheDocument()
  })

  it('names the way back when theater mode is on', () => {
    renderFrame({ theater: { active: true, onToggle: vi.fn() } })
    expect(screen.getByRole('button', { name: '預設檢視' })).toHaveAttribute('aria-pressed', 'true')
  })
})
