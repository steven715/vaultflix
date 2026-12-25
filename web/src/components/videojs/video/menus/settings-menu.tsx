import type { ComponentProps } from 'react';

import { PlaybackRateSubmenu } from '@/components/videojs/ui/playback-rate-submenu';
import { SettingsMenu } from '@/components/videojs/ui/settings-menu';

export type VideoSettingsMenuProps = Omit<NonNullable<ComponentProps<typeof SettingsMenu>>, 'children'>;

export function VideoSettingsMenu(props: VideoSettingsMenuProps = {}) {
  return (
    <SettingsMenu {...props}>
      <PlaybackRateSubmenu />
    </SettingsMenu>
  );
}
