'use client';

import '../styles/video/neutral.css';
import type { ComponentProps, ReactNode } from 'react';

import { BufferingIndicator } from '@/components/videojs/ui/buffering-indicator';
import { Container } from '@/components/videojs/ui/container';
import { Poster } from '@/components/videojs/ui/poster';
import { Title } from '@/components/videojs/ui/title';
import { cn } from '@/lib/resolve-class-name';

import { VideoGestures } from './behaviors/gestures';
import { VideoHotkeys } from './behaviors/hotkeys';
import { VideoStatusIndicators } from './display/status-indicators';
import { NeutralVideoControls } from './layout/controls';

export interface VideoSkinProps extends Omit<NonNullable<ComponentProps<typeof Container>>, 'children'> {
  children?: ReactNode;
  renderPoster?: NonNullable<ComponentProps<typeof Poster>>['renderImage'];
  renderThumbnail?: NonNullable<ComponentProps<typeof NeutralVideoControls>>['renderThumbnail'];
  startControls?: NonNullable<ComponentProps<typeof NeutralVideoControls>>['startControls'];
  endControls?: NonNullable<ComponentProps<typeof NeutralVideoControls>>['endControls'];
}

export function VideoSkin({
  children,
  className,
  renderPoster,
  renderThumbnail,
  startControls,
  endControls,
  ...props
}: VideoSkinProps = {}) {
  return (
    <Container
      className={cn(
        'pointer-fine:not-data-controls-visible:not-data-controls-disabled:cursor-none',
        '[&>[data-cross-origin-frame]]:m-0 [&>[data-cross-origin-frame]]:block [&>[data-cross-origin-frame]]:w-full [&>[data-cross-origin-frame]]:max-w-full',
        '[&>[data-cross-origin-frame]]:rounded-[inherit] [&>[data-cross-origin-frame]]:h-full!',
        '[&>[data-cross-origin-frame]]:min-w-0 [&>[data-cross-origin-frame]]:min-h-0',
        className
      )}
      data-theme="neutral"
      data-preset="video"
      {...props}
    >
      {children}
      <Poster renderImage={renderPoster} />
      <BufferingIndicator />
      <Title />

      <NeutralVideoControls renderThumbnail={renderThumbnail} startControls={startControls} endControls={endControls} />

      <VideoHotkeys />
      <VideoGestures />
      <VideoStatusIndicators />
    </Container>
  );
}
