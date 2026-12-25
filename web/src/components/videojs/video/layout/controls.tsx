import { Controls, BufferingIndicator, Time, Tooltip } from '@videojs/react';
import type { ComponentProps, ReactNode } from 'react';

import { ButtonTooltip } from '@/components/videojs/ui/button-tooltip';
import { FullscreenButton } from '@/components/videojs/ui/fullscreen-button';
import { PiPButton } from '@/components/videojs/ui/pip-button';
import { PlayButton } from '@/components/videojs/ui/play-button';
import { SeekButton } from '@/components/videojs/ui/seek-button';
import { TimeSlider } from '@/components/videojs/ui/time-slider';
import { VolumePopover } from '@/components/videojs/ui/volume-popover';
import { SEEK_STEP_SECONDS } from '@/components/player/seekStep';
import { cn } from '@/lib/resolve-class-name';

import { VideoSettingsMenu } from '../menus/settings-menu';

export interface NeutralVideoControlsProps {
  renderThumbnail?: NonNullable<ComponentProps<typeof TimeSlider>>['renderThumbnail'];
  /** Extra buttons after the play and seek buttons. */
  startControls?: ReactNode;
  /** Extra buttons before the fullscreen button. */
  endControls?: ReactNode;
}

export function NeutralVideoControls({ renderThumbnail, startControls, endControls }: NeutralVideoControlsProps = {}) {
  return (
    <Controls.Root>
      <BufferingIndicator className={'group/buffering contents'}>
        <Controls.Group
          className={cn(
            'group/center pointer-events-none absolute top-1/2 left-1/2 z-30 flex -translate-1/2 items-center rtl:flex-row-reverse gap-6',
            'transition-[filter,opacity,scale] duration-media-controls-enter ease-out',
            'not-data-visible:opacity-0 not-data-visible:scale-media-hidden not-data-visible:duration-media-controls',
            'pointer-fine:not-data-visible:blur-media-hidden',
            'group-data-visible/buffering:hidden',
            'media-max-5xs:[--media-center-play-started-opacity:1]',
            'media-max-5xs:[--media-center-play-started-pointer-events:auto]'
          )}
        >
          <PlayButton
            className={cn(
              'pointer-events-auto group-not-data-visible/center:pointer-events-none',
              'text-media-controls-foreground!',
              'size-14.5! media-max-360:size-10! rounded-[50%]! [corner-shape:round]!',
              'bg-media-backdrop/40! hover:bg-media-backdrop/60! focus-visible:bg-media-backdrop/60!',
              'media-high-contrast:bg-media-background!',
              'data-started:not-focus-visible:[opacity:var(--media-center-play-started-opacity,0)]!',
              'data-started:not-focus-visible:[pointer-events:var(--media-center-play-started-pointer-events,none)]!'
            )}
            iconClassName={'size-7! media-max-360:size-5!'}
          />
        </Controls.Group>
      </BufferingIndicator>
      <Controls.Backdrop
        className={cn(
          'pointer-events-none absolute inset-0 z-10 rounded-[inherit]',
          'bg-(image:--media-controls-gradient) bg-bottom bg-no-repeat bg-size-[100%_var(--media-controls-bottom-gradient-height)]',
          'transition-opacity duration-media-controls ease-out not-data-visible:opacity-0',
          'not-data-started:[visibility:var(--media-controls-before-start,hidden)]',
          'media-before-start-fade:not-data-started:opacity-0',
          'media-max-5xs:hidden!'
        )}
      />
      <Controls.Content
        className={cn(
          'video-controls',
          'group/controls text-media-controls-foreground text-shadow-media',
          'duration-media-controls-enter ease-out',
          'not-data-started:[visibility:var(--media-controls-before-start,hidden)]',
          'media-before-start-fade:not-data-started:opacity-0',
          'absolute inset-x-0.5 bottom-0.5 z-30 flex items-center rtl:flex-row-reverse gap-x-2 rounded-media-controls bg-transparent p-1 media-high-contrast:bg-media-background',
          'transition-[filter,opacity,translate]',
          'not-data-visible:pointer-events-none not-data-visible:opacity-0',
          'not-data-visible:duration-media-controls',
          'not-data-visible:translate-y-media-hidden-offset pointer-fine:not-data-visible:blur-media-hidden',
          'media-2xl:inset-x-2 media-2xl:bottom-2',
          'media-2xl:[--media-popover-side-offset:--spacing(3)]',
          'media-2xl:[--media-tooltip-side-offset:var(--media-popover-side-offset)]',
          'flex-wrap media-max-2xs:gap-x-1 media-2xl:flex-nowrap'
        )}
      >
        <Tooltip.Provider>
          <Controls.Group className={'flex flex-1 items-center rtl:flex-row-reverse gap-px media-2xl:flex-none'}>
            <ButtonTooltip side="top">
              <PlayButton className={'media-max-5xs:hidden!'} />
            </ButtonTooltip>
            <ButtonTooltip side="top">
              <SeekButton seconds={-SEEK_STEP_SECONDS} className={'media-max-xs:hidden!'} />
            </ButtonTooltip>
            <ButtonTooltip side="top">
              <SeekButton seconds={SEEK_STEP_SECONDS} className={'media-max-xs:hidden!'} />
            </ButtonTooltip>
            {startControls}
            <VolumePopover className={'media-max-5xs:hidden'} showTooltip side="right" orientation="horizontal" />
            <Time.Group
              className={cn(
                'flex items-center rtl:flex-row-reverse gap-1',
                'ml-3 media-max-2xs:ml-1.5 media-max-5xs:hidden!',
                'transition-opacity duration-media-instant ease-out',
                'group-has-[[data-volume-level][aria-expanded=true]]/controls:opacity-0'
              )}
            >
              <Time.Value
                className={cn(
                  'border-0 bg-transparent p-0 text-inherit font-[inherit] [font-size:inherit] [font-weight:inherit] leading-[inherit] tracking-[inherit] text-shadow-[inherit]',
                  'cursor-pointer rounded-sm tabular-nums focus-ring-media',
                  'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
                  'transition-[outline-color,outline-offset] duration-media-fast ease-out',
                  'focus-visible:outline-media-ring focus-visible:outline-offset-2',
                  'supports-[corner-shape:squircle]:rounded-2xl supports-[corner-shape:squircle]:[corner-shape:squircle]'
                )}
                type="current"
                toggle
              />
              <Time.Separator className={'hidden media-2xl:inline media-2xl:text-media-controls-foreground/60'} />
              <Time.Value
                className={
                  'hidden tabular-nums transition-opacity duration-media-slow ease-out data-unavailable:opacity-50 media-2xl:inline media-2xl:text-media-controls-foreground/60'
                }
                type="duration"
              />
            </Time.Group>
          </Controls.Group>

          <Controls.Group
            className={cn(
              '@container/video-time-controls -order-1 flex flex-none basis-full items-center px-1.5',
              '[--media-slider-height:--spacing(5)]',
              'media-2xl:order-none media-2xl:min-w-0 media-2xl:flex-1',
              'media-2xl:[--media-slider-height:--spacing(8)]',
              'media-2xl:mask-media-volume media-2xl:[mask-size:200%_100%] media-max-5xs:hidden',
              'group-has-[[data-volume-level][aria-expanded=true]]/controls:media-2xl:mask-media-volume-open'
            )}
          >
            <TimeSlider previewOverflow="clamp" renderThumbnail={renderThumbnail} />
          </Controls.Group>

          <Controls.Group
            className={cn(
              'flex flex-1 items-center rtl:flex-row-reverse justify-end gap-px media-2xl:flex-none',
              'media-max-2xl:mask-media-volume media-max-2xl:[mask-size:400%_100%]',
              'group-has-[[data-volume-level][aria-expanded=true]]/controls:media-max-2xl:mask-media-volume-open'
            )}
          >
            <VideoSettingsMenu className={'media-max-3xs:hidden'} />
            <Controls.Group className={'flex items-center rtl:flex-row-reverse gap-px'}>
              <ButtonTooltip side="top">
                <PiPButton className={'media-max-2xs:hidden'} />
              </ButtonTooltip>
              {endControls}
              <ButtonTooltip side="top">
                <FullscreenButton className={'media-max-4xs:hidden'} />
              </ButtonTooltip>
            </Controls.Group>
          </Controls.Group>
        </Tooltip.Provider>
      </Controls.Content>
    </Controls.Root>
  );
}
