import { describe, it, expect } from 'vitest'
import { resumePosition } from './useStreamSource'

describe('resumePosition', () => {
  it.each([
    ['resumes in the middle', 300, 3600, 300],
    ['starts at the beginning without progress', 0, 3600, 0],
    ['starts over when watched to the end', 3600, 3600, 0],
    ['starts over within the last 10 seconds of a long video', 3591, 3600, 0],
    ['still resumes 11 seconds before the end', 3589, 3600, 3589],
    ['keeps the margin small on a short video', 9, 20, 9],
    ['resumes as told when the duration is unknown', 300, 0, 300],
  ])('%s', (_name, progress, duration, expected) => {
    expect(resumePosition(progress, duration)).toBe(expected)
  })
})
