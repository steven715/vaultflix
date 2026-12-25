import { describe, expect, it } from 'vitest'
import { storyboardCues } from './storyboard'
import type { Storyboard } from '../types'

const storyboard = (over: Partial<Storyboard> = {}): Storyboard => ({
  interval_seconds: 10,
  frame_width: 160,
  frame_height: 90,
  columns: 10,
  rows: 10,
  frame_count: 205,
  sprite_urls: ['/minio/s0', '/minio/s1', '/minio/s2'],
  ...over,
})

describe('storyboardCues', () => {
  it('gives every frame the interval it shows', () => {
    const cues = storyboardCues(storyboard(), 2050)
    expect(cues).toHaveLength(205)
    expect(cues[0]).toMatchObject({ startTime: 0, endTime: 10 })
    expect(cues[57]).toMatchObject({ startTime: 570, endTime: 580 })
  })

  // Frame n is at column n % columns, row n / columns of sprite n / (columns * rows):
  // the same arithmetic the server packs them with.
  it.each([
    [0, '/minio/s0', 0, 0],
    [9, '/minio/s0', 1440, 0],
    [10, '/minio/s0', 0, 90],
    [57, '/minio/s0', 1120, 450],
    [99, '/minio/s0', 1440, 810],
    [100, '/minio/s1', 0, 0],
    [204, '/minio/s2', 640, 0],
  ])('frame %i is cut from %s at %i,%i', (n, url, x, y) => {
    expect(storyboardCues(storyboard(), 2050)[n].value).toEqual({ url, width: 160, height: 90, coords: { x, y } })
  })

  it('follows the layout the Storyboard was made with', () => {
    const cues = storyboardCues(
      storyboard({ interval_seconds: 5, frame_width: 120, frame_height: 68, columns: 4, rows: 2, frame_count: 9, sprite_urls: ['/a', '/b'] }),
      45,
    )
    expect(cues[5]).toEqual({ startTime: 25, endTime: 30, value: { url: '/a', width: 120, height: 68, coords: { x: 120, y: 68 } } })
    expect(cues[8].value).toMatchObject({ url: '/b', coords: { x: 0, y: 0 } })
  })

  // The last keyframe can be well before the end; the tail keeps showing it
  // instead of an empty preview.
  it('stretches the last frame to the end of the Video', () => {
    const cues = storyboardCues(storyboard({ frame_count: 3, sprite_urls: ['/minio/s0'] }), 47)
    expect(cues[2]).toMatchObject({ startTime: 20, endTime: 47 })
  })

  it('never ends the last frame before its own interval', () => {
    const cues = storyboardCues(storyboard({ frame_count: 3, sprite_urls: ['/minio/s0'] }), 0)
    expect(cues[2]).toMatchObject({ startTime: 20, endTime: 30 })
  })

  it('leaves out frames whose sprite has no URL', () => {
    const cues = storyboardCues(storyboard({ frame_count: 205, sprite_urls: ['/minio/s0'] }), 2050)
    expect(cues).toHaveLength(100)
  })

  it.each([
    ['no frames', { frame_count: 0 }],
    ['no interval', { interval_seconds: 0 }],
    ['no grid', { columns: 0 }],
  ])('makes no cues from a Storyboard with %s', (_name, over) => {
    expect(storyboardCues(storyboard(over), 2050)).toEqual([])
  })
})
