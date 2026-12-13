import Hls from 'hls.js'
import type { HlsInstance, HlsPort } from './streamSource'

// The server sends no bytes for an HLS Segment until it has finished producing
// it (ffmpeg remux, or a libx264 transcode that may also wait for a free
// transcode slot), and aborting the request kills that ffmpeg run. hls.js'
// default 10s time-to-first-byte would abort slow segments and restart the
// work on every retry, so wait as long as the server's own transcode timeout
// (3 min) plus headroom for waiting on a slot.
const segmentLoadPolicy = {
  default: {
    maxTimeToFirstByteMs: 5 * 60_000,
    maxLoadTimeMs: 6 * 60_000,
    timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
    errorRetry: { maxNumRetry: 6, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
  },
}

// hlsPort is the real hls.js behind the Stream Source's HlsPort seam.
export const hlsPort: HlsPort = {
  isSupported: () => Hls.isSupported(),
  create: () => new Hls({ fragLoadPolicy: segmentLoadPolicy }) as unknown as HlsInstance,
  events: { error: Hls.Events.ERROR, manifestParsed: Hls.Events.MANIFEST_PARSED },
}
