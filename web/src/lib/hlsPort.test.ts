import { describe, expect, it, vi } from 'vitest'
import type Hls from 'hls.js'
import { hlsPort } from './hlsPort'

// hls.js calls config.xhrSetup before every request and opens the request
// itself only if xhrSetup has not.
function setupRequest(rewriteUrl: (url: string) => string, url: string) {
  const instance = hlsPort.create({ rewriteUrl }) as unknown as Hls
  const xhr = { open: vi.fn() }
  void instance.config.xhrSetup?.(xhr as unknown as XMLHttpRequest, url)
  instance.destroy()
  return xhr
}

describe('hlsPort', () => {
  it('opens a request at the rewritten URL', () => {
    const xhr = setupRequest((url) => url.replace('token=t1', 'token=t2'), '/hls/seg_00001.ts?token=t1')
    expect(xhr.open).toHaveBeenCalledWith('GET', '/hls/seg_00001.ts?token=t2', true)
  })

  it('leaves a request whose URL is unchanged for hls.js to open', () => {
    const xhr = setupRequest((url) => url, '/hls/seg_00001.ts?token=t1')
    expect(xhr.open).not.toHaveBeenCalled()
  })
})
