# ADR-0016: Draw player controls with Video.js 10 around a `<video>` the Stream Source owns

- Status: Accepted
- Date: 2026-12-25

## Context

The player used the browser's native `<video controls>`. Native controls differ per browser, cannot be styled to the design system, and offer no place for our own buttons (next video, skip, speed memory).

Everything that makes playback work lives in the Stream Source (`web/src/lib/streamSource.ts`): choosing direct vs HLS, the "preparing" poll on 503, refreshing an expired Stream Token and returning to the position, resuming from Watch Progress, and the Safari native-HLS fallback with its unmount cleanup. A player library that loads media itself would compete with all of that.

ROADMAP named Vidstack as the headless candidate. Vidstack is now in security-only maintenance until January 2028; its team, with the Plyr and Media Chrome teams, moved to Video.js 10, which is stable.

## Decision

- **Video.js 10 (`@videojs/react`) draws the controls only.** `PlayerFrame` renders its plain `Video` component (a native `<video>`) inside a skin. The component never receives `src`; the Stream Source sets it (or attaches hls.js) through the element ref exactly as before. `usePlaybackStats` and `usePlaybackSession` keep observing the same element.
- **hls.js stays ours.** We do not use `@videojs/hlsjs-video`: the Stream Source needs hls.js' status codes (503 / 422 / 401) and its own load policy.
- **Video.js' error feature is removed from the player.** The Stream Source decides what a media error means; the library's error dialog would appear during a token refresh that is about to succeed.
- **Only the zh-TW locale pack ships.** The default i18n provider emits every locale as a chunk and the PWA precaches all chunks.

A prototype was checked in Chrome against all three Play Modes, resume, the "preparing" poll and token recovery, with `main` as the baseline: behaviour was the same.

## Alternatives rejected

- **Hand-written control bar**: no dependency, but sliders, menus, focus handling, touch gestures, fullscreen and their accessibility are weeks of edge cases that the library already covers.
- **Vidstack / Plyr / Media Chrome**: all superseded by Video.js 10.
- **Video.js with its HLS media component**: gives quality menus for free, but hides the status codes the Stream Source acts on, and there is only one rendition anyway (ABR is deferred in ROADMAP).

## Consequences

- The player chunk grows from about 164 KB to 250 KB gzip, plus 12 KB of CSS. It loads only on the player page, but the PWA precaches it.
- We depend on a library that is new (10.x). Because it only draws controls, falling back to native controls is a small change in `PlayerFrame`.
- The packaged skin brings its own keyboard shortcuts, tap gestures and a right-click menu (which links to videojs.org).
- Controls that depend on features we do not feed (quality and audio-track menus, captions) stay empty or hidden.
- Changing which buttons exist or how they are arranged requires copying the skin source into the repo; the packaged skin only exposes colours, fonts and radius.
- Safari's native-HLS path was not re-tested (no Safari on the development machine).
