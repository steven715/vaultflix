import { Hotkey } from '@videojs/react';

import { PlaybackHotkeys } from './playback-hotkeys';

export interface VideoHotkeysProps {
  disabled?: boolean | undefined;
}

export function VideoHotkeys({ disabled = false }: VideoHotkeysProps = {}) {
  return (
    <>
      <PlaybackHotkeys disabled={disabled} />
      <Hotkey disabled={disabled} target="document" keys="f" action="toggleFullscreen" />
      <Hotkey disabled={disabled} target="document" keys="i" action="togglePictureInPicture" />
    </>
  );
}
