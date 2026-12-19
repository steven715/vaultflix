import { describe, expect, it, vi, beforeEach } from 'vitest'
import client from './client'
import { ApiError } from './errors'
import { getTodayHero } from './recommendations'

vi.mock('./client', () => ({ default: { get: vi.fn() } }))

describe('getTodayHero', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks for the browser\'s local day', async () => {
    vi.mocked(client.get).mockResolvedValue({ data: { video_id: 'v1' } })
    await expect(getTodayHero()).resolves.toEqual({ video_id: 'v1' })
    expect(client.get).toHaveBeenCalledWith('/recommendations/today/hero', { params: { date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) } })
  })

  // 404 means nothing is left to recommend: no Hero, not an error.
  it('is null when there is nothing to feature', async () => {
    vi.mocked(client.get).mockRejectedValue(new ApiError(404, 'not_found', 'no video', null))
    await expect(getTodayHero()).resolves.toBeNull()
  })

  it('rejects on other failures', async () => {
    const err = new ApiError(500, 'internal_error', 'boom', null)
    vi.mocked(client.get).mockRejectedValue(err)
    await expect(getTodayHero()).rejects.toBe(err)
  })
})
