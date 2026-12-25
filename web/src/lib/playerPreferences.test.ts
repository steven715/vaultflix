import { describe, it, expect, beforeEach } from 'vitest'
import { applyPlayerPreferences, rememberPlaybackRate, rememberVolume } from './playerPreferences'

describe('playerPreferences', () => {
  beforeEach(() => localStorage.clear())

  it('applies what an earlier element remembered', () => {
    const before = document.createElement('video')
    before.volume = 0.4
    before.playbackRate = 1.5
    rememberVolume(before)
    rememberPlaybackRate(before)

    const next = document.createElement('video')
    applyPlayerPreferences(next)

    expect(next.volume).toBe(0.4)
    expect(next.playbackRate).toBe(1.5)
    // A reload resets playbackRate to the default one: it has to follow too.
    expect(next.defaultPlaybackRate).toBe(1.5)
  })

  it('leaves the element alone when nothing is remembered', () => {
    const el = document.createElement('video')
    applyPlayerPreferences(el)
    expect(el.volume).toBe(1)
    expect(el.playbackRate).toBe(1)
  })

  it.each([
    ['vaultflix-volume', 'loud'],
    ['vaultflix-volume', '7'],
    ['vaultflix-playback-rate', '0'],
    ['vaultflix-playback-rate', 'NaN'],
  ])('ignores an unusable stored %s (%s)', (key, value) => {
    localStorage.setItem(key, value)
    const el = document.createElement('video')
    applyPlayerPreferences(el)
    expect(el.volume).toBe(1)
    expect(el.playbackRate).toBe(1)
  })
})
