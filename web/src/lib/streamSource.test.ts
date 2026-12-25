import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startStreamSource, type HlsInstance, type HlsPort, type StreamPlayMode, type StreamState } from './streamSource'
import { MAX_PREPARING_RETRIES, PREPARING_RETRY_DELAY_MS } from './hlsError'

class FakeMedia extends EventTarget {
  src = ''
  currentTime = 0
  loads = 0
  nativeHls = false
  plays = 0
  load() {
    this.loads += 1
  }
  play() {
    this.plays += 1
    return Promise.resolve()
  }
  removeAttribute(name: string) {
    if (name === 'src') this.src = ''
  }
  canPlayType(type: string) {
    return this.nativeHls && type === 'application/vnd.apple.mpegurl' ? 'maybe' : ''
  }
  fire(type: string) {
    this.dispatchEvent(new Event(type))
  }
}

class FakeHls implements HlsInstance {
  sources: string[] = []
  media: unknown = null
  destroyed = false
  // What hls.js asks before every request: the URL to really fetch.
  rewriteUrl: (url: string) => string = (url) => url
  private handlers = new Map<string, (evt: unknown, data: never) => void>()
  on(event: string, cb: (evt: unknown, data: never) => void) {
    this.handlers.set(event, cb)
  }
  loadSource(url: string) {
    this.sources.push(url)
  }
  attachMedia(el: unknown) {
    this.media = el
  }
  destroy() {
    this.destroyed = true
  }
  emit(event: string, data: unknown = {}) {
    this.handlers.get(event)?.(event, data as never)
  }
}

function fakeHlsPort(supported: boolean) {
  const instances: FakeHls[] = []
  const port: HlsPort = {
    isSupported: () => supported,
    create: ({ rewriteUrl }) => {
      const h = new FakeHls()
      h.rewriteUrl = rewriteUrl
      instances.push(h)
      return h
    },
    events: { error: 'error', manifestParsed: 'parsed' },
  }
  return { port, instances }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

const HOUR = 3600

function setup(opts: {
  playMode: StreamPlayMode
  startAt?: number
  hlsSupported?: boolean
  nativeHls?: boolean
  expiresInSeconds?: number
}) {
  const media = new FakeMedia()
  media.nativeHls = opts.nativeHls ?? false
  const { port, instances } = fakeHlsPort(opts.hlsSupported ?? true)
  const tokens = ['t1', 't2', 't3']
  const fetchToken = vi.fn(async () => {
    const t = tokens.shift()
    if (!t) throw new Error('no more tokens')
    return { token: t, expiresInSeconds: opts.expiresInSeconds ?? HOUR }
  })
  const states: StreamState[] = []
  const positions: Array<[number, string]> = []
  const source = startStreamSource({
    media,
    video: { id: 'v1', playMode: opts.playMode, streamUrl: '/api/videos/v1/stream' },
    startAt: opts.startAt ?? 0,
    fetchToken,
    hls: port,
    onState: (s) => states.push(s),
    onPositionSet: (seconds, reason) => positions.push([seconds, reason]),
  })
  const last = () => states[states.length - 1]
  return { media, instances, fetchToken, states, last, positions, source }
}

describe('startStreamSource: direct', () => {
  it('loads the stream with a fresh token', async () => {
    const { media, last } = setup({ playMode: 'direct' })
    await flush()
    expect(media.src).toBe('/api/videos/v1/stream?token=t1')
    expect(media.loads).toBe(1)
    media.fire('loadedmetadata')
    expect(last()).toEqual({ status: 'playing' })
  })

  it('resumes from startAt on the first load and reports it', async () => {
    const { media, positions } = setup({ playMode: 'direct', startAt: 300 })
    await flush()
    media.fire('loadedmetadata')
    expect(media.currentTime).toBe(300)
    expect(positions).toEqual([[300, 'resume']])
  })

  it('refreshes the token once on a media error and restores the position', async () => {
    const { media, fetchToken, positions } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.currentTime = 1234
    media.fire('error')
    await flush()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(media.src).toBe('/api/videos/v1/stream?token=t2')
    media.currentTime = 0
    media.fire('loadedmetadata')
    expect(media.currentTime).toBe(1234)
    expect(positions).toEqual([[1234, 'recovery']])
  })

  it('fails after a second error in the same episode', async () => {
    const { media, last } = setup({ playMode: 'direct' })
    await flush()
    media.fire('error')
    await flush()
    media.fire('error')
    expect(last()).toEqual({ status: 'failed', reason: 'media-error' })
  })

  it('a successful reload restores the one-refresh budget', async () => {
    const { media, fetchToken, last } = setup({ playMode: 'direct' })
    await flush()
    media.fire('error')
    await flush()
    media.fire('loadedmetadata') // recovered
    media.fire('error')
    await flush()
    expect(fetchToken).toHaveBeenCalledTimes(3)
    expect(last()).not.toEqual({ status: 'failed', reason: 'media-error' })
  })

  // Regression: Chrome pauses a <video> that hits a network error before the
  // error handler runs and reports the pause after it, so `paused` says nothing
  // about what the viewer was doing; the play / pause events do.
  it('keeps playing after a recovery when it was playing', async () => {
    const { media } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.fire('play')
    media.fire('error')
    media.fire('pause') // Chrome's own pause, reported after the error
    await flush()
    media.fire('emptied') // the reload
    media.fire('loadedmetadata')
    expect(media.plays).toBe(1)
  })

  it('stays paused after a recovery when the viewer had paused it', async () => {
    const { media } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.fire('play')
    media.fire('pause')
    media.fire('error')
    await flush()
    media.fire('loadedmetadata')
    expect(media.plays).toBe(0)
  })

  it('does not start a Video that was never played', async () => {
    const { media } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.fire('error')
    await flush()
    media.fire('loadedmetadata')
    expect(media.plays).toBe(0)
  })

  // A refused play() fires no play event; the reload it followed did pause.
  it('a recovery whose play() was refused does not count as playing', async () => {
    const { media } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.fire('play')
    media.fire('error')
    await flush()
    media.fire('emptied')
    media.fire('loadedmetadata') // play() #1, refused: no play event
    media.fire('error')
    await flush()
    media.fire('loadedmetadata')
    expect(media.plays).toBe(1)
  })

  it('a refused play() after a recovery is not an error', async () => {
    const { media, last } = setup({ playMode: 'direct' })
    await flush()
    media.fire('loadedmetadata')
    media.fire('play')
    media.play = () => Promise.reject(new Error('NotAllowedError'))
    media.fire('error')
    await flush()
    media.fire('loadedmetadata')
    await flush()
    expect(last()).toEqual({ status: 'playing' })
  })

  it('errors while the refresh is still in flight do not use up the recovery', async () => {
    const { media, fetchToken, last } = setup({ playMode: 'direct' })
    await flush()
    media.fire('error')
    media.fire('error')
    await flush()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(last()).toEqual({ status: 'loading' })
  })

  // A src cannot change without reloading the element, so direct stays on
  // recover-on-error (about 0.1s) instead of renewing ahead of time.
  it('does not renew the Stream Token ahead of time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    try {
      const { media, fetchToken } = setup({ playMode: 'direct' })
      await vi.advanceTimersByTimeAsync(0)
      media.fire('loadedmetadata')
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports a missing first token separately from a failed refresh', async () => {
    const media = new FakeMedia()
    const states: StreamState[] = []
    startStreamSource({
      media,
      video: { id: 'v1', playMode: 'direct', streamUrl: '/s' },
      startAt: 0,
      fetchToken: async () => {
        throw new Error('403')
      },
      hls: fakeHlsPort(true).port,
      onState: (s) => states.push(s),
      onPositionSet: () => {},
    })
    await flush()
    expect(states[states.length - 1]).toEqual({ status: 'failed', reason: 'token-unavailable' })
  })

  it('reports a failed token refresh', async () => {
    const { media, fetchToken, last } = setup({ playMode: 'direct' })
    await flush()
    fetchToken.mockRejectedValueOnce(new Error('401'))
    media.fire('error')
    await flush()
    expect(last()).toEqual({ status: 'failed', reason: 'token-refresh-failed' })
    media.fire('error') // a failure is final: later errors do not rename it
    expect(last()).toEqual({ status: 'failed', reason: 'token-refresh-failed' })
  })
})

// remux and transcode share the HLS path: only how the server cuts each HLS
// Segment differs, so every HLS behaviour must hold for both.
describe.each(['remux', 'transcode'] as const)('startStreamSource: %s', (playMode) => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  // Under fake timers, settle the token fetch with an explicit tick rather than
  // letting real time move the clock (docs/conventions/frontend.md).
  const tick = () => vi.advanceTimersByTimeAsync(0)

  it('plays through hls.js when MSE is available', async () => {
    const { media, instances } = setup({ playMode })
    await tick()
    expect(instances).toHaveLength(1)
    expect(instances[0].sources).toEqual(['/api/videos/v1/hls/index.m3u8?token=t1'])
    expect(instances[0].media).toBe(media)
    expect(media.src).toBe('')
  })

  it('polls while the Keyframe Index is being prepared, then plays', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    const hls = instances[0]
    hls.emit('error', { fatal: true, response: { code: 503 } })
    expect(last()).toEqual({ status: 'preparing' })
    await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS)
    expect(hls.sources).toHaveLength(2)
    hls.emit('parsed')
    expect(last()).toEqual({ status: 'loading' })
  })

  it('gives up preparing after the retry limit', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    const hls = instances[0]
    for (let i = 0; i <= MAX_PREPARING_RETRIES; i++) {
      hls.emit('error', { fatal: true, response: { code: 503 } })
      await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS)
    }
    expect(last()).toEqual({ status: 'failed', reason: 'preparing-timeout' })
  })

  it('stops polling when the Keyframe Index could not be built', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    const hls = instances[0]
    hls.emit('error', { fatal: true, response: { code: 503 } })
    await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS)
    hls.emit('error', { fatal: true, response: { code: 422 } })
    expect(last()).toEqual({ status: 'failed', reason: 'index-failed' })
    await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS * 3)
    expect(hls.sources).toHaveLength(2)
  })

  // Polled for a while, then a different error: that error, not a timeout.
  it('does not call a non-503 failure after polling a timeout', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    const hls = instances[0]
    hls.emit('error', { fatal: true, response: { code: 503 } })
    await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS)
    hls.emit('error', { fatal: true, response: { code: 500 } })
    expect(last()).toEqual({ status: 'failed', reason: 'stream-load-failed' })
  })

  it('treats any other fatal hls.js error as a stream load failure', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    instances[0].emit('error', { fatal: true, response: { code: 500 } })
    expect(last()).toEqual({ status: 'failed', reason: 'stream-load-failed' })
  })

  it('ignores non-fatal hls.js errors', async () => {
    const { instances, last } = setup({ playMode })
    await tick()
    instances[0].emit('error', { fatal: false })
    expect(last()).toEqual({ status: 'loading' })
  })

  it('falls back to native HLS without MSE', async () => {
    const { media, instances } = setup({ playMode, hlsSupported: false, nativeHls: true })
    await tick()
    expect(instances).toHaveLength(0)
    expect(media.src).toBe('/api/videos/v1/hls/index.m3u8?token=t1')
  })

  it('reports an unsupported browser', async () => {
    const { last } = setup({ playMode, hlsSupported: false })
    await tick()
    expect(last()).toEqual({ status: 'failed', reason: 'unsupported' })
  })

  it('dispose tears down hls.js and the pending retry', async () => {
    const { instances, source } = setup({ playMode })
    await tick()
    const hls = instances[0]
    hls.emit('error', { fatal: true, response: { code: 503 } })
    source.dispose()
    await vi.advanceTimersByTimeAsync(PREPARING_RETRY_DELAY_MS)
    expect(hls.destroyed).toBe(true)
    expect(hls.sources).toHaveLength(1)
  })

  // Regression: segment URLs carry the token the manifest was loaded with, so
  // once it expires (STREAM_TOKEN_EXPIRY_MINUTES, default 60) every HLS Segment
  // gets a 401 — a long remux Video used to fail mid-playback.
  it('an expired token under hls.js (401) refreshes it and resumes at the same position', async () => {
    const { media, instances, fetchToken, positions, last } = setup({ playMode })
    await tick()
    media.fire('loadedmetadata')
    media.currentTime = 3700
    instances[0].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(instances[0].destroyed).toBe(true)
    expect(instances[1].sources).toEqual(['/api/videos/v1/hls/index.m3u8?token=t2'])
    expect(last()).not.toEqual(expect.objectContaining({ status: 'failed' }))
    media.fire('loadedmetadata')
    expect(positions).toEqual([[3700, 'recovery']])
  })

  it('a 401 before the first load still resumes from Watch Progress', async () => {
    const { media, instances, positions } = setup({ playMode, startAt: 600 })
    await tick()
    instances[0].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    media.fire('loadedmetadata')
    expect(media.currentTime).toBe(600)
    expect(positions).toEqual([[600, 'resume']])
  })

  // Regression: with a single quality level hls.js keeps retrying a 401 HLS
  // Segment (fragLoadPolicy.errorRetry, 6 tries, ~32s) and only then calls it
  // fatal. The token is what is wrong, so act on the first one.
  it('a 401 hls.js is still retrying (non-fatal) refreshes the token at once', async () => {
    const { media, instances, fetchToken, positions } = setup({ playMode })
    await tick()
    media.fire('loadedmetadata')
    media.currentTime = 3700
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    await tick()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(instances[0].destroyed).toBe(true)
    expect(instances[1].sources).toEqual(['/api/videos/v1/hls/index.m3u8?token=t2'])
    media.fire('loadedmetadata')
    expect(positions).toEqual([[3700, 'recovery']])
  })

  it('more 401s while the refresh is in flight do not use up the recovery', async () => {
    const { instances, fetchToken, last } = setup({ playMode })
    await tick()
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    instances[0].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(instances).toHaveLength(2)
    expect(last()).not.toEqual(expect.objectContaining({ status: 'failed' }))
  })

  it('keeps playing after a recovery when it was playing', async () => {
    const { media, instances } = setup({ playMode })
    await tick()
    media.fire('loadedmetadata')
    media.fire('play')
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    await tick()
    media.fire('emptied') // hls.js detaching reloads the element
    media.fire('loadedmetadata')
    expect(media.plays).toBe(1)
  })

  describe('renewing the Stream Token ahead of time', () => {
    // These assert on the exact moment a timer fires, so the clock must not
    // also follow real time (docs/conventions/frontend.md「假時鐘測試」).
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: false })
    })

    const hlsSegmentUrl = '/api/videos/v1/hls/seg_00042.ts?token=t1'
    // An hour-long token is renewed five minutes before it runs out.
    const renewAfterMs = (HOUR - 300) * 1000
    // Renewal only runs while the viewer has the Video playing.
    const startPlaying = async (opts: { expiresInSeconds?: number; hlsSupported?: boolean; nativeHls?: boolean } = {}) => {
      const started = setup({ playMode, ...opts })
      await tick()
      started.media.fire('loadedmetadata')
      started.media.fire('play')
      return started
    }

    it('swaps the token into later requests without reloading the stream', async () => {
      const { instances, fetchToken, last } = await startPlaying()
      expect(instances[0].rewriteUrl(hlsSegmentUrl)).toBe(hlsSegmentUrl)
      await vi.advanceTimersByTimeAsync(renewAfterMs - 1)
      expect(fetchToken).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchToken).toHaveBeenCalledTimes(2)
      expect(instances).toHaveLength(1)
      expect(instances[0].destroyed).toBe(false)
      expect(instances[0].rewriteUrl(hlsSegmentUrl)).toBe('/api/videos/v1/hls/seg_00042.ts?token=t2')
      expect(last()).toEqual({ status: 'playing' })
    })

    it('keeps renewing for as long as it plays', async () => {
      const { instances, fetchToken } = await startPlaying()
      await vi.advanceTimersByTimeAsync(renewAfterMs)
      await vi.advanceTimersByTimeAsync(renewAfterMs)
      expect(fetchToken).toHaveBeenCalledTimes(3)
      expect(instances[0].rewriteUrl(hlsSegmentUrl)).toBe('/api/videos/v1/hls/seg_00042.ts?token=t3')
    })

    it('leaves other query parameters alone', async () => {
      const { instances } = await startPlaying()
      await vi.advanceTimersByTimeAsync(renewAfterMs)
      expect(instances[0].rewriteUrl('/x/seg.ts?a=1&token=t1&b=2')).toBe('/x/seg.ts?a=1&token=t2&b=2')
      expect(instances[0].rewriteUrl('/x/seg.ts?a=1')).toBe('/x/seg.ts?a=1')
    })

    // Nobody is watching a paused Video: an idle tab must not keep asking for
    // tokens (a 401 there would also sign the viewer out).
    it('waits while the Video is paused and renews as soon as it plays again', async () => {
      const { media, instances, fetchToken } = await startPlaying()
      media.fire('pause')
      await vi.advanceTimersByTimeAsync(3 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
      media.fire('play')
      await tick()
      expect(fetchToken).toHaveBeenCalledTimes(2)
      expect(instances[0].rewriteUrl(hlsSegmentUrl)).toBe('/api/videos/v1/hls/seg_00042.ts?token=t2')
      // and the new token starts its own clock
      await vi.advanceTimersByTimeAsync(renewAfterMs)
      expect(fetchToken).toHaveBeenCalledTimes(3)
    })

    it('does not renew for a Video that was never played', async () => {
      const { media, fetchToken } = setup({ playMode })
      await tick()
      media.fire('loadedmetadata')
      await vi.advanceTimersByTimeAsync(3 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    it('playing again before the renewal is due does not renew early', async () => {
      const { media, fetchToken } = await startPlaying()
      media.fire('pause')
      media.fire('play')
      await tick()
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    // A broken lifetime from the server must not turn into a request loop.
    it('never renews more often than every five seconds', async () => {
      const { fetchToken } = await startPlaying({ expiresInSeconds: 1 })
      await vi.advanceTimersByTimeAsync(4999)
      expect(fetchToken).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchToken).toHaveBeenCalledTimes(2)
    })

    it('a short-lived token is renewed halfway through its life', async () => {
      const { fetchToken } = await startPlaying({ expiresInSeconds: 60 })
      await vi.advanceTimersByTimeAsync(29_999)
      expect(fetchToken).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchToken).toHaveBeenCalledTimes(2)
    })

    it('a failed renewal is not retried: playback goes on and the 401 that follows recovers', async () => {
      const { instances, fetchToken, last } = await startPlaying()
      fetchToken.mockRejectedValueOnce(new Error('offline'))
      await vi.advanceTimersByTimeAsync(renewAfterMs)
      expect(fetchToken).toHaveBeenCalledTimes(2)
      expect(last()).toEqual({ status: 'playing' })
      expect(instances[0].rewriteUrl(hlsSegmentUrl)).toBe(hlsSegmentUrl)
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(2)

      instances[0].emit('error', { fatal: false, response: { code: 401 } })
      await tick()
      expect(instances[1].sources).toEqual(['/api/videos/v1/hls/index.m3u8?token=t2'])
    })

    it('a recovery restarts the renewal clock from the new token', async () => {
      const { instances, fetchToken } = await startPlaying()
      await vi.advanceTimersByTimeAsync(renewAfterMs - 1000)
      instances[0].emit('error', { fatal: false, response: { code: 401 } })
      await tick()
      expect(fetchToken).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(renewAfterMs - 1)
      expect(fetchToken).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchToken).toHaveBeenCalledTimes(3)
    })

    it.each([
      ['no lifetime', 0],
      ['a lifetime that is not a number', Number.NaN],
    ])('does not renew a token with %s', async (_name, expiresInSeconds) => {
      const { fetchToken } = await startPlaying({ expiresInSeconds })
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    // setTimeout wraps past 2^31-1 ms and would fire at once, renewing in a loop.
    it('a token that lives for months does not renew in a loop', async () => {
      const { fetchToken } = await startPlaying({ expiresInSeconds: 90 * 24 * HOUR })
      await vi.advanceTimersByTimeAsync(HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    it('stops when the Stream Source is disposed', async () => {
      const { source, fetchToken } = await startPlaying()
      source.dispose()
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    it('stops once the stream has failed', async () => {
      const { instances, fetchToken, last } = await startPlaying()
      instances[0].emit('error', { fatal: true, response: { code: 500 } })
      expect(last()).toEqual({ status: 'failed', reason: 'stream-load-failed' })
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })

    it('native HLS does not renew ahead of time', async () => {
      const { fetchToken } = await startPlaying({ hlsSupported: false, nativeHls: true })
      await vi.advanceTimersByTimeAsync(2 * HOUR * 1000)
      expect(fetchToken).toHaveBeenCalledTimes(1)
    })
  })

  // hls.js is still retrying the HLS Segment when the refresh fails; its next
  // 401 must not replace the reason the viewer is shown.
  it('a failed token refresh stays the reported failure while hls.js goes on retrying', async () => {
    const { instances, fetchToken, last } = setup({ playMode })
    await tick()
    fetchToken.mockRejectedValueOnce(new Error('offline'))
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    await tick()
    expect(last()).toEqual({ status: 'failed', reason: 'token-refresh-failed' })
    instances[0].emit('error', { fatal: false, response: { code: 401 } })
    instances[0].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    expect(last()).toEqual({ status: 'failed', reason: 'token-refresh-failed' })
    expect(fetchToken).toHaveBeenCalledTimes(2)
  })

  it('a second 401 before playback recovers fails instead of looping', async () => {
    const { instances, fetchToken, last } = setup({ playMode })
    await tick()
    instances[0].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    instances[1].emit('error', { fatal: true, response: { code: 401 } })
    await tick()
    expect(fetchToken).toHaveBeenCalledTimes(2)
    expect(last()).toEqual({ status: 'failed', reason: 'stream-load-failed' })
  })

  it('a media error under hls.js refreshes the token and rebuilds hls.js at the same position', async () => {
    const { media, instances, positions } = setup({ playMode })
    await tick()
    media.fire('loadedmetadata')
    media.currentTime = 900
    media.fire('error')
    await tick()
    expect(instances[0].destroyed).toBe(true)
    expect(instances[1].sources).toEqual(['/api/videos/v1/hls/index.m3u8?token=t2'])
    media.fire('loadedmetadata')
    expect(positions).toEqual([[900, 'recovery']])
  })

  it('a media error on native HLS refreshes the token into the src', async () => {
    const { media } = setup({ playMode, hlsSupported: false, nativeHls: true })
    await tick()
    media.fire('error')
    await tick()
    expect(media.src).toBe('/api/videos/v1/hls/index.m3u8?token=t2')
  })
})

describe('startStreamSource: lifecycle', () => {
  it('stops reacting after dispose', async () => {
    const { media, fetchToken, source, states } = setup({ playMode: 'direct' })
    source.dispose()
    await flush()
    media.fire('error')
    await flush()
    expect(fetchToken).toHaveBeenCalledTimes(1)
    expect(media.src).toBe('')
    expect(states).toEqual([{ status: 'loading' }])
  })
})
