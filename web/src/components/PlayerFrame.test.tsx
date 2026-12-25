import { createRef } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import PlayerFrame from './PlayerFrame'

const RATE_KEY = 'vaultflix-playback-rate'

function renderFrame(props: { title?: string } = {}) {
  const videoRef = createRef<HTMLVideoElement>()
  render(<PlayerFrame videoRef={videoRef} {...props} />)
  const video = videoRef.current!
  const player = document.querySelector<HTMLElement>('[data-preset="video"]')!
  return { video, player }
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

  it('hands the controls back when the player goes away', async () => {
    const videoRef = createRef<HTMLVideoElement>()
    const { unmount } = render(<PlayerFrame videoRef={videoRef} title="Evening film" />)
    await waitFor(() => expect(handlers.play).toBeTruthy())

    unmount()

    expect(handlers.play).toBeNull()
    expect(session.metadata).toBeNull()
  })
})
