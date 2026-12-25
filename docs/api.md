# Vaultflix API Reference

All endpoints live under `/api` and require a valid JWT, except `POST /api/auth/register`,
`POST /api/auth/login`, and `GET /health` (unauthenticated, used by the Docker healthcheck).
The token is read from the `Authorization: Bearer <token>` header, falling back to a `?token=`
query parameter for contexts that cannot set headers (`<video src>`, WebSocket upgrade).
Every role below is enforced by the route table in [`cmd/server/routes.go`](../cmd/server/routes.go): admin may call every route, viewer only the routes marked for it, and a stream token only the stream routes for its own Video (ADR-0013).

## Authentication

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| POST | `/api/auth/register` | Register a new account | Public |
| POST | `/api/auth/login` | Login, returns JWT token | Public |
| GET | `/api/me` | Get current user info | viewer+ |
| GET | `/api/videos/:id/stream-token` | Issue a short-lived token scoped to one video and to the streaming routes | viewer+ |

## Videos

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/videos` | List videos (paginated, searchable, filterable) | viewer+ |
| GET | `/api/videos/:id` | Video detail: stream URL, play mode, presigned thumbnail/preview URLs, and `storyboard` when the Video has one (`{interval_seconds, frame_width, frame_height, columns, rows, frame_count, sprite_urls}`; frame *n* covers `[n × interval, (n+1) × interval)` and sits in sprite `n ÷ (columns × rows)`, row-major; `sprite_urls` are presigned `/minio/…` paths; the field is absent when there is no Storyboard) | viewer+ |
| GET | `/api/videos/:id/stream` | Stream bytes (HTTP Range; X-Accel-Redirect in production; 409 `source_unavailable` when the Media Source is disabled) | viewer+ |
| GET | `/api/videos/:id/hls/index.m3u8` | HLS playlist for `remux` play mode (other modes → 404; 409 `source_unavailable` when the Media Source is disabled; 503 `stream_not_ready` — and only that — while the Keyframe Index is probed) | viewer+ |
| GET | `/api/videos/:id/hls/:segment` | HLS Segment (ffmpeg-generated, disk-cached; same 404/409/503 rules as the playlist) | viewer+ |
| PUT | `/api/videos/:id` | Update video metadata | admin |
| DELETE | `/api/videos/:id` | Delete video (DB + MinIO) | admin |

## Tags

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/tags` | List all tags (filterable by category) | viewer+ |
| POST | `/api/tags` | Create a tag | admin |
| POST | `/api/videos/:id/tags` | Add tag to video | admin |
| DELETE | `/api/videos/:id/tags/:tagId` | Remove tag from video | admin |

## Watch History & Playback

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| POST | `/api/watch-history` | Save playback progress | viewer+ |
| GET | `/api/watch-history` | List watch history | viewer+ |
| DELETE | `/api/watch-history` | Clear watch history | viewer+ |
| POST | `/api/watch-sessions/heartbeat` | Accumulate real watch time | viewer+ |
| POST | `/api/playback/telemetry` | Report playback telemetry (time-to-first-frame, stalls) | viewer+ |
| GET | `/api/admin/playback/telemetry` | Aggregated telemetry summary | admin |

## Favorites

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/favorites` | List favorites | viewer+ |
| POST | `/api/favorites` | Add favorite | viewer+ |
| DELETE | `/api/favorites/:videoId` | Remove favorite | viewer+ |

## Recommendations

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/recommendations/today` | Today's admin picks, or random unwatched Videos (drawn again each call) | viewer+ |
| GET | `/api/recommendations/today/hero` | The one Video the home page features today: the first admin pick, or an unwatched Video fixed for the user and `date`; 404 when there is none | viewer+ |
| GET | `/api/recommendations` | List picks by date | admin |
| POST | `/api/recommendations` | Add a pick | admin |
| PUT | `/api/recommendations/:id` | Update sort order | admin |
| DELETE | `/api/recommendations/:id` | Remove a pick | admin |

## Users

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/users` | List users | admin |
| POST | `/api/users` | Create a user | admin |
| PUT | `/api/users/:id/enable` | Enable / disable a user | admin |
| PUT | `/api/users/:id/password` | Reset a user's password | admin |
| DELETE | `/api/users/:id` | Delete a user | admin |

## Media Sources

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/media-sources` | List all media sources (with video counts) | admin |
| POST | `/api/media-sources` | Create a media source | admin |
| PUT | `/api/media-sources/:id` | Update media source label/enabled | admin |
| DELETE | `/api/media-sources/:id` | Delete a media source | admin |

## Import Jobs

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| POST | `/api/videos/import` | Start an Import Job → 202; 409 while the Media Lane is busy (the message names the running Job, ADR-0014) | admin |
| GET | `/api/import-jobs/active` | Get the running Import Job (`null` when none) | admin |
| GET | `/api/import-jobs/:id` | Get the latest Import Job by ID (404 for an older one) | admin |
| POST | `/api/import-jobs/:id/cancel` | Cancel an Import Job after its current file → 204; files already imported stay | admin |

## Metadata Enrichment

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| POST | `/api/videos/:id/enrich` | Scrape metadata for one video | admin |
| GET | `/api/videos/:id/suggestions` | List pending metadata suggestions | admin |
| POST | `/api/videos/:id/suggestions/:sid/accept` | Accept a suggestion | admin |
| DELETE | `/api/videos/:id/suggestions/:sid` | Reject a suggestion | admin |
| POST | `/api/enrich-jobs` | Start a batch enrichment job | admin |
| GET | `/api/enrich-jobs/active` | Get the running batch job | admin |
| DELETE | `/api/enrich-jobs/:jid` | Cancel a batch job | admin |

## Admin: Analytics & Backfill

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/admin/analytics` | Library and viewing analytics | admin |
| POST | `/api/admin/backfill-jobs` | Start a Backfill Job: body `{"kind": "preview" \| "storyboard" \| "codec" \| "keyframe" \| "code"}` → 202 `{job_id, kind}`; 400 unknown kind; 409 while the Media Lane is busy with any Backfill or Import Job (the message names it, ADR-0014). Progress over WS `backfill_*` with `kind` | admin |
| GET | `/api/admin/backfill-jobs/active` | Get the latest Backfill Job (any kind; running or finished) | admin |
| POST | `/api/admin/backfill-jobs/:id/cancel` | Cancel a Backfill Job after its current Video | admin |

## WebSocket

| Method | Path | Description | Auth |
|--------|------|-------------|------|
| GET | `/api/ws` | WebSocket connection (Job progress, notifications; message protocol in [conventions/websocket.md](conventions/websocket.md)) | viewer+ |

For full request/response details, see the handler source code in [`internal/handler/`](../internal/handler/)
and the route table in [`cmd/server/routes.go`](../cmd/server/routes.go) (the public `register` / `login` / `/health` routes are registered in `cmd/server/main.go`).

> Domain vocabulary (Media Source, Import Job, Enrichment, Metadata Suggestion, Play Mode…) is defined in [GLOSSARY.md](../GLOSSARY.md).
