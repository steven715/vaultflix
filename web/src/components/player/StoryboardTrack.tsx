import { useMemo } from 'react'
import { useCreateTextTrack } from '@videojs/react'
import { storyboardCues } from '@/lib/storyboard'
import type { Storyboard } from '@/types'

interface StoryboardTrackProps {
  storyboard: Storyboard
  durationSeconds: number
}

/**
 * Gives the player a Video's Storyboard: the scrub bar then shows the frame
 * under the pointer. The track outlives source changes, so mount this with a
 * `key` per Video.
 */
export default function StoryboardTrack({ storyboard, durationSeconds }: StoryboardTrackProps) {
  // The same array across renders: a new one would replace the track.
  const cues = useMemo(() => storyboardCues(storyboard, durationSeconds), [storyboard, durationSeconds])
  useCreateTextTrack({ kind: 'metadata', label: 'thumbnails', cues })
  return null
}
