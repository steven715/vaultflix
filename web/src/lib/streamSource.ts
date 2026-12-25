// Stream Source：決定一部 Video 用哪條路徑播放、把它接到 <video> 上，並負責
// 播放中的恢復——Keyframe Index 準備中的輪詢、Stream Token 到期前換新（hls.js）、
// 過期時換新並回到原位繼續播、初次載入時從 Watch Progress 繼續。頁面只看它回報的狀態。
//
// 不依賴 React：media 元素、hls.js 與取得 token 的函式都由呼叫端注入，
// 測試換成 fake 即可。
import { classifyHlsError, PREPARING_RETRY_DELAY_MS, type HlsErrorDataLike } from './hlsError'

// direct plays the original file; remux and transcode both play over HLS (the
// server decides how each HLS Segment is cut).
export type StreamPlayMode = 'direct' | 'remux' | 'transcode'

export type StreamFailure =
  | 'media-error' // <video> 換過一次 token 後仍出錯
  | 'stream-load-failed' // hls.js 的致命錯誤：非「準備中」，或換過 token 仍 401
  | 'preparing-timeout' // Keyframe Index 準備中，輪詢到上限仍未就緒
  | 'index-failed' // Keyframe Index 探測失敗（422），輪詢無用
  | 'token-unavailable' // 初次取得 stream token 失敗
  | 'token-refresh-failed' // 出錯後換新 token 失敗
  | 'unsupported' // 瀏覽器既無 MSE 也無原生 HLS

/** Why the Stream Source moved the playback position itself. */
export type PositionReason = 'resume' | 'recovery'

export type StreamState =
  | { status: 'loading' }
  | { status: 'preparing' }
  | { status: 'playing' }
  | { status: 'failed'; reason: StreamFailure }

/** The subset of HTMLVideoElement the Stream Source drives. */
export interface StreamMedia extends EventTarget {
  src: string
  currentTime: number
  play(): Promise<void>
  load(): void
  removeAttribute(name: string): void
  canPlayType(type: string): string
}

export interface HlsInstance {
  on(event: string, cb: (evt: unknown, data: never) => void): void
  loadSource(url: string): void
  attachMedia(media: never): void
  destroy(): void
}

/** hls.js as the Stream Source sees it; see hlsPort.ts for the real adapter. */
export interface HlsPort {
  isSupported(): boolean
  /** rewriteUrl is asked for the URL to really fetch, before every request. */
  create(options: { rewriteUrl: (url: string) => string }): HlsInstance
  events: { error: string; manifestParsed: string }
}

export interface StreamToken {
  token: string
  /** Seconds until the server stops accepting it. */
  expiresInSeconds: number
}

export interface StreamSourceOptions {
  media: StreamMedia
  video: { id: string; playMode: StreamPlayMode; streamUrl: string }
  /** Watch Progress to resume from on the first load (0 = from the start). */
  startAt: number
  fetchToken: (videoId: string) => Promise<StreamToken>
  hls: HlsPort
  onState: (state: StreamState) => void
  /** Called whenever the Stream Source moves the playback position itself. */
  onPositionSet: (seconds: number, reason: PositionReason) => void
}

export interface StreamSource {
  dispose(): void
}

const HLS_MIME = 'application/vnd.apple.mpegurl'
const TOKEN_PARAM = /([?&]token=)[^&]*/
// Renew this long before the Stream Token runs out, or halfway through the
// life of a token too short for that.
const RENEW_LEAD_SECONDS = 300
// Whatever lifetime the server reports, never ask more often than this.
const MIN_RENEW_DELAY_MS = 5000
// setTimeout wraps past this and would fire at once.
const MAX_TIMER_MS = 2 ** 31 - 1

/** How long to wait before renewing a Stream Token; null = never. */
function renewDelayMs(expiresInSeconds: number): number | null {
  if (!(expiresInSeconds > 0)) return null
  const seconds = Math.max(expiresInSeconds - RENEW_LEAD_SECONDS, expiresInSeconds / 2)
  return Math.min(Math.max(seconds * 1000, MIN_RENEW_DELAY_MS), MAX_TIMER_MS)
}

export function startStreamSource(opts: StreamSourceOptions): StreamSource {
  const { media, video } = opts
  let disposed = false
  let state: StreamState = { status: 'loading' }
  let hls: HlsInstance | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let preparingRetries = 0
  // One token refresh per error episode; a successful load restores it.
  let refreshUsed = false
  // True while a recovery's token is being fetched: errors until it lands come
  // from the transport that is about to be replaced.
  let recovering = false
  let firstLoad = true
  let pendingSeek: number | null = null
  // Whether the viewer has it playing, kept from the element's own events.
  // `paused` cannot be read at the time of an error: Chrome pauses a <video>
  // that hits a network error before the handler runs, and only reports that
  // pause afterwards.
  let viewerPlaying = false
  let playAfterRecovery = false
  let token = ''
  let renewTimer: ReturnType<typeof setTimeout> | undefined
  // The renewal came due while nothing was playing; it runs on the next play.
  let renewalDue = false
  // Only hls.js can change token mid-stream (it asks withToken before every
  // request). A <video> src — direct, native HLS — cannot change without a
  // reload, so those wait for the error and recover.
  const renewsAhead = video.playMode !== 'direct' && opts.hls.isSupported()

  const setState = (next: StreamState) => {
    if (disposed) return
    state = next
    opts.onState(next)
  }
  const stopRenewing = () => {
    if (renewTimer !== undefined) clearTimeout(renewTimer)
    renewTimer = undefined
    renewalDue = false
  }
  const fail = (reason: StreamFailure) => {
    stopRenewing()
    setState({ status: 'failed', reason })
  }

  const withToken = (url: string) => url.replace(TOKEN_PARAM, (_match, param: string) => param + token)

  function adoptToken(next: StreamToken) {
    token = next.token
    stopRenewing()
    const delay = renewsAhead ? renewDelayMs(next.expiresInSeconds) : null
    if (delay != null) renewTimer = setTimeout(renew, delay)
  }

  // renew swaps in a fresh Stream Token before the current one expires, so
  // playback never meets a 401. One attempt per token: if it fails, the 401
  // that follows goes through recover. A Video nobody is watching waits for
  // the next play instead: an idle tab should not keep asking for tokens.
  function renew() {
    renewTimer = undefined
    renewalDue = !viewerPlaying
    if (renewalDue) return
    opts.fetchToken(video.id).then(
      (next) => {
        if (!disposed && state.status !== 'failed') adoptToken(next)
      },
      () => {},
    )
  }

  function teardownTransport() {
    if (retryTimer !== undefined) clearTimeout(retryTimer)
    retryTimer = undefined
    hls?.destroy()
    hls = null
  }

  function attachHls(url: string) {
    const instance = opts.hls.create({ rewriteUrl: withToken })
    hls = instance
    instance.on(opts.hls.events.error, (_evt, data: HlsErrorDataLike) => {
      // The transport is being replaced, or the stream has already failed.
      if (recovering || state.status === 'failed') return
      const action = classifyHlsError(data, preparingRetries)
      if (action === 'retry-preparing') {
        preparingRetries += 1
        setState({ status: 'preparing' })
        retryTimer = setTimeout(() => instance.loadSource(url), PREPARING_RETRY_DELAY_MS)
      } else if (action === 'refresh-token') {
        recover('stream-load-failed')
      } else if (action === 'preparing-timeout' || action === 'index-failed') {
        fail(action)
      } else if (action === 'fatal') {
        fail('stream-load-failed')
      }
    })
    instance.on(opts.hls.events.manifestParsed, () => {
      preparingRetries = 0
      if (state.status === 'preparing') setState({ status: 'loading' })
    })
    instance.loadSource(url)
    instance.attachMedia(media as never)
  }

  function attach(next: StreamToken) {
    if (disposed) return
    recovering = false
    adoptToken(next)
    teardownTransport()
    if (video.playMode === 'direct') {
      media.src = `${video.streamUrl}?token=${token}`
      media.load()
      return
    }
    const url = `/api/videos/${video.id}/hls/index.m3u8?token=${token}`
    // hls.js (MSE) wins over native HLS: Chrome answers "maybe" to the HLS MIME
    // type but stalls on our VOD stream (see docs/streaming.md).
    if (opts.hls.isSupported()) {
      attachHls(url)
    } else if (media.canPlayType(HLS_MIME)) {
      media.src = url
    } else {
      fail('unsupported')
    }
  }

  function onLoadedMetadata() {
    if (disposed) return
    refreshUsed = false
    if (pendingSeek != null) {
      media.currentTime = pendingSeek
      opts.onPositionSet(pendingSeek, 'recovery')
      pendingSeek = null
    } else if (firstLoad && opts.startAt > 0) {
      media.currentTime = opts.startAt
      opts.onPositionSet(opts.startAt, 'resume')
    }
    firstLoad = false
    if (playAfterRecovery) {
      playAfterRecovery = false
      // A refused play() (autoplay policy) leaves it paused for the viewer.
      media.play().catch(() => {})
    }
    setState({ status: 'playing' })
  }

  // recover refreshes the Stream Token once per error episode and reloads at
  // the current position, playing again if it was playing; a second failure
  // before playback resumes is final.
  function recover(finalReason: StreamFailure) {
    // A failure is final: later errors must not rename it.
    if (disposed || recovering || state.status === 'failed') return
    if (refreshUsed) {
      fail(finalReason)
      return
    }
    refreshUsed = true
    // Before the first load there is no position to return to: let the reload
    // resume from Watch Progress instead.
    pendingSeek = firstLoad ? null : media.currentTime
    playAfterRecovery = viewerPlaying
    recovering = true
    opts.fetchToken(video.id).then(attach, () => {
      recovering = false
      fail('token-refresh-failed')
    })
  }

  function onError() {
    recover('media-error')
  }
  const onPlay = () => {
    viewerPlaying = true
    if (renewalDue) renew()
  }
  // A reload (emptied) pauses the element without a pause event.
  const onStopped = () => {
    viewerPlaying = false
  }
  const listeners: Array<[string, () => void]> = [
    ['loadedmetadata', onLoadedMetadata],
    ['error', onError],
    ['play', onPlay],
    ['pause', onStopped],
    ['emptied', onStopped],
  ]

  for (const [type, listener] of listeners) media.addEventListener(type, listener)
  opts.onState(state)
  opts.fetchToken(video.id).then(attach, () => fail('token-unavailable'))

  return {
    dispose() {
      if (disposed) return
      disposed = true
      for (const [type, listener] of listeners) media.removeEventListener(type, listener)
      stopRenewing()
      teardownTransport()
      if (media.src) {
        media.removeAttribute('src')
        media.load()
      }
    },
  }
}
