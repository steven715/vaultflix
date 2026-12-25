import { useHotkey } from '@videojs/react'
import { Button } from '@/components/videojs/ui/button'
import { ButtonTooltip } from '@/components/videojs/ui/button-tooltip'
import { NextIcon } from './icons'

/**
 * Control-bar button (and Shift+N) that moves on to the next video. Hidden on a
 * narrow player, where the bar is full; Up Next sits right below it there.
 */
export default function NextButton({ onNext }: { onNext: () => void }) {
  useHotkey({ keys: 'Shift+n', target: 'document', repeatable: false, onActivate: onNext })
  return (
    <ButtonTooltip side="top" label="下一部（Shift+N）">
      <Button aria-label="下一部" onClick={onNext} className="media-max-md:hidden!">
        <NextIcon className="size-media-icon drop-shadow-media-icon" />
      </Button>
    </ButtonTooltip>
  )
}
