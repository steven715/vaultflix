import type { Storyboard } from '../types'

/** One Storyboard frame as the player's thumbnails track takes it. */
export interface StoryboardCue {
  startTime: number
  endTime: number
  value: { url: string; width: number; height: number; coords: { x: number; y: number } }
}

/**
 * The cues of a Storyboard: for each frame, the seconds it stands for and
 * where to cut it out of its sprite. The last frame runs to the end of the
 * Video.
 */
export function storyboardCues(storyboard: Storyboard, durationSeconds: number): StoryboardCue[] {
  const { interval_seconds: interval, frame_width: width, frame_height: height, columns, rows } = storyboard
  const perSprite = columns * rows
  if (interval <= 0 || perSprite <= 0) return []

  const count = Math.min(storyboard.frame_count, storyboard.sprite_urls.length * perSprite)
  const cues: StoryboardCue[] = []
  for (let n = 0; n < count; n++) {
    const inSprite = n % perSprite
    const end = (n + 1) * interval
    cues.push({
      startTime: n * interval,
      endTime: n === count - 1 ? Math.max(end, durationSeconds) : end,
      value: {
        url: storyboard.sprite_urls[Math.floor(n / perSprite)],
        width,
        height,
        coords: { x: (inSprite % columns) * width, y: Math.floor(inSprite / columns) * height },
      },
    })
  }
  return cues
}
