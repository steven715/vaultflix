import { Hotkey } from '@videojs/react';

export interface PlaybackHotkeysProps {
  disabled?: boolean | undefined;
}

/**
 * Shortcuts that work anywhere on the page carry `target="document"`. Keys the
 * page needs when the player is not focused (arrows up/down, Home, End scroll it)
 * stay scoped to the player.
 */
export function PlaybackHotkeys({ disabled = false }: PlaybackHotkeysProps = {}) {
  return (
    <>
      <Hotkey disabled={disabled} target="document" keys="Space" action="togglePaused" />
      <Hotkey disabled={disabled} target="document" keys="k" action="togglePaused" />
      <Hotkey disabled={disabled} target="document" keys="m" action="toggleMuted" />
      <Hotkey disabled={disabled} target="document" keys="ArrowRight" action="seekStep" />
      <Hotkey disabled={disabled} target="document" keys="ArrowLeft" action="seekStep" />
      <Hotkey disabled={disabled} target="document" keys="l" action="seekStep" />
      <Hotkey disabled={disabled} target="document" keys="j" action="seekStep" />
      <Hotkey disabled={disabled} keys="ArrowUp" action="volumeStep" />
      <Hotkey disabled={disabled} keys="ArrowDown" action="volumeStep" />
      <Hotkey disabled={disabled} target="document" keys="0-9" action="seekToPercent" />
      <Hotkey disabled={disabled} keys="Home" action="seekToPercent" value={0} />
      <Hotkey disabled={disabled} keys="End" action="seekToPercent" value={100} />
      <Hotkey disabled={disabled} target="document" keys=">" action="speedUp" />
      <Hotkey disabled={disabled} target="document" keys="<" action="speedDown" />
    </>
  );
}
