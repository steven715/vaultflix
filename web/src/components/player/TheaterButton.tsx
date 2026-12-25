import { useHotkey } from '@videojs/react'
import { Button } from '@/components/videojs/ui/button'
import { ButtonTooltip } from '@/components/videojs/ui/button-tooltip'
import { TheaterEnterIcon, TheaterExitIcon } from './icons'

interface TheaterButtonProps {
  active: boolean
  onToggle: () => void
}

/**
 * Control-bar button (and the T key) for theater mode: the player takes the
 * page's full width. Only offered where the page has a side column to give up.
 */
export default function TheaterButton({ active, onToggle }: TheaterButtonProps) {
  useHotkey({ keys: 't', target: 'document', repeatable: false, onActivate: onToggle })
  const label = active ? '預設檢視' : '劇院模式'
  const Glyph = active ? TheaterExitIcon : TheaterEnterIcon
  return (
    <ButtonTooltip side="top" label={`${label}（T）`}>
      <Button aria-label={label} aria-pressed={active} onClick={onToggle} className="max-lg:hidden!">
        <Glyph className="size-media-icon drop-shadow-media-icon" />
      </Button>
    </ButtonTooltip>
  )
}
