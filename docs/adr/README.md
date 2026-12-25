# Architecture Decision Records

Short, **immutable** notes capturing *why* a non-obvious architectural choice was made — the alternatives rejected and the consequences accepted.

## Conventions

- One decision per file: `NNNN-kebab-title.md`.
- **Append-only.** Don't rewrite a past ADR to match new reality — supersede it with a new ADR and set the old one's status to `Superseded by ADR-NNNN`. This immutability is what keeps ADRs from rotting the way living docs (SPEC, plans) do.
- Format: Nygard-style — Status, Context, Decision, Alternatives rejected, Consequences.
- Per-feature design specs and implementation plans are working documents: keep them out of the repo (or delete them in the PR that ships the feature), and capture the durable decision here on merge. Earlier specs and plans were distilled this way and removed; the full history remains in git.

## Index

| ADR | Title | Status |
|-----|-------|--------|
| [0001](0001-local-disk-media-sources.md) | Keep videos on local disk, manage paths via a `media_sources` table | Accepted |
| [0002](0002-stream-auth-query-param-token.md) | Authenticate media streaming via a `?token=` query param | Accepted |
| [0003](0003-async-import-in-memory-no-queue.md) | Run async import as an in-memory goroutine, no job queue | Superseded by 0014 |
| [0004](0004-soft-delete-users.md) | Soft-delete users via `disabled_at` | Accepted |
| [0005](0005-build-once-sha-image-compose-overrides.md) | Build the API once as a SHA-tagged image; layer envs with compose overrides | Superseded by 0011 |
| [0006](0006-playback-hud-stall-classification.md) | Classify playback stalls as starved-vs-codec in the HUD | Accepted |
| [0007](0007-pwa-service-worker-cache-boundary.md) | PWA service worker never caches `/api` or `/minio`; prompt-to-update | Accepted |
| [0008](0008-xaccel-stream-offload.md) | Offload stream bytes to nginx via X-Accel-Redirect, env-gated | Accepted (supersedes the local-disk `http.ServeFile` prod path) |
| [0009](0009-jellyfin-scale-on-the-fly-streaming.md) | Position streaming as Jellyfin-scale on-the-fly, not YouTube-scale pre-processing | Accepted |
| [0010](0010-performer-maker-entities-enrichment-suggestions.md) | Performers and Makers are entities, not Tags; Enrichment only produces Suggestions | Accepted |
| [0011](0011-single-stack-local-build.md) | One local-build stack; drop the GHCR artifact and the dev/prod split | Accepted (supersedes 0005) |
| [0012](0012-repository-tests-against-real-postgres.md) | Test repository SQL against the integration stack's real Postgres | Accepted |
| [0013](0013-route-table-replaces-casbin.md) | One route table declares access; drop Casbin | Accepted |
| [0014](0014-job-lanes.md) | Jobs run on in-memory Job Lanes that refuse, not queue | Accepted (supersedes 0003) |
| [0015](0015-viewing-data-three-stores.md) | Keep Watch Progress, Watch Sessions and Playback Telemetry in three separate stores | Accepted |
| [0016](0016-videojs-controls-around-stream-source.md) | Draw player controls with Video.js 10 around a `<video>` the Stream Source owns | Accepted |
| [0017](0017-own-the-videojs-skin-source.md) | Keep the Video.js skin source in the repo | Accepted (amends 0016) |
| [0018](0018-storyboard-from-keyframes-as-api-data.md) | Build the Storyboard from keyframes and deliver it as API data | Accepted |

> Other living docs: [ROADMAP.md](../../ROADMAP.md) (what's next), [README.md](../../README.md) (what's built, how to run it), [GLOSSARY.md](../../GLOSSARY.md) (domain vocabulary).
