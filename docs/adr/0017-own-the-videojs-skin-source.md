# ADR-0017: Keep the Video.js skin source in the repo

- Status: Accepted (amends the consequences of ADR-0016)
- Date: 2026-12-25

## Context

ADR-0016 adopted Video.js 10 with its packaged skin, which only exposes colours, fonts and radius. The next round of player work needs to change the control bar itself: ±10 s buttons, a next-video button, a theater-mode button, shortcuts that work on the whole page, a title that shows only in fullscreen. None of that is possible from outside the packaged skin.

Video.js publishes the same skin as source through a shadcn registry (`https://shadcn.videojs.org/r/react/neutral/`), meant to be copied and edited.

## Decision

- **The skin source lives in `web/src/components/videojs/`** (about 40 files, taken from the registry at `@videojs/react` 10.10.0). We edit it directly. Player parts we write ourselves live next to it in `web/src/components/player/`, so a later comparison with upstream shows what is ours.
- **Parts the player does not feed are deleted**, not hidden: cast, AirPlay, captions, quality and audio-track menus, the error dialog (ADR-0016) and the right-click menu (it links to videojs.org).
- **Two dependencies come with the source**, both required by it:
  - `cn` (from the shadcn-ui organisation): merges Tailwind class names so a class passed in replaces the skin's own instead of both applying. The skin's overrides rely on it.
  - `@videojs/core`: already installed as a dependency of `@videojs/react`; the skin source imports types and menu texts from it, so it is listed directly at the same version.
- **The `@/` import alias** (to `web/src/`) is added because registry files use it. Existing code keeps relative imports.

## Alternatives rejected

- **Stay on the packaged skin and add our buttons beside it**: the control bar's order and the shortcuts would stay out of reach; buttons outside the skin do not follow its hide/show and fullscreen behaviour.
- **Write our own skin from the Video.js primitives**: the registry source already is that, tested by upstream.
- **Replace `cn` with plain string joining**: two classes for the same property would both apply and CSS order would decide, which is how the 16:9 bug of ADR-0016's prototype appeared.

## Consequences

- We own about 2,700 lines of UI source. Upstream fixes to the skin no longer arrive with a package update; they have to be pulled from the registry and merged by hand (see `docs/conventions/frontend.md`, "Skin 原始碼在 repo 裡").
- The registry can be ahead of the installed package: a component fetched later may use an API the installed version lacks.
- `cn` declares Node 22 or later; CI and the Docker build use Node 20. Tests and the production build were run under Node 20 and pass, and npm only warns. If a later `cn` release really needs Node 22, the build images move up.
- The player chunk is about 264 KB gzip (250 KB with the packaged skin).
- ADR-0016's notes on the packaged skin's right-click menu and on needing to copy the source are superseded by this record.
