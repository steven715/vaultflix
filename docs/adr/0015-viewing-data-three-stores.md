# ADR-0015: Keep Watch Progress, Watch Sessions and Playback Telemetry in three separate stores

- Status: Accepted
- Date: 2026-12-19 (records decisions made 2026-07-05 / 2026-07-06 in the admin-analytics and playback-telemetry designs, which were deleted once distilled here)

## Context

Three features record what happens when someone plays a Video, and each needs a different shape:

- **Continue Watching** needs the last position per user and Video (`watch_history`, one row per pair, overwritten).
- **Admin analytics** needs real watch time, views, active users and daily trends. `watch_history` cannot answer that: it keeps only the latest position, so "how long" and "on which day" are lost.
- **Playback quality** (time-to-first-frame, stalls, fatal errors per Play Mode, LAN vs external) needs one summary per playback, written once at the end.

## Decision

- **`watch_sessions`: one row per playback, accumulated by heartbeats.** The frontend creates a `session_id` (uuid) on every fresh open and sends a heartbeat every 15 s; the server UPSERTs by id and adds the delta to `watched_seconds`. The frontend counts only real playback progress and clamps each delta to `[0, 22]` s (15 × 1.5), so seeks and background tabs do not inflate watch time. A playback counts as a view at `watched_seconds >= 10`.
- **`playback_telemetry`: one immutable row per playback**, written when the session ends. It is a separate table because its lifecycle (write once) differs from `watch_sessions` (continuous upsert). Sharing a row would make the two write paths collide.
- **Network scope is decided by the server** from the request's source IP (RFC 1918 → `lan`), not reported by the client. The client cannot reliably know whether it is on the LAN.
- **Telemetry uses the viewer JWT**, the same as heartbeats. These are JS `POST`s that can set headers; Stream Tokens exist only for bare `<video src>` requests.
- **No backfill and no retention job.** Analytics start from the day `watch_sessions` shipped; `watch_history` would produce fake durations and dates. Rows are kept forever, and queries read only their time window.
- **Analytics aggregate all users** with one `days` window that drives the whole page, KPIs included. There is no per-user analytics page.

## Alternatives rejected

- **Derive analytics from `watch_history`**: it keeps only the last position.
- **One table for sessions and telemetry**: the heartbeat and end-of-session write paths would collide.
- **Per-event stall time series, `play_mode × scope` cross aggregation, rollups/cron cleanup**: more than a single-user server needs (ADR-0009).

## Consequences

- One playback writes to up to three tables. Their row counts do not have to match: a 2-second open creates a session but not a view.
- `c.ClientIP()` works behind nginx because gin trusts every proxy by default and nginx forwards `X-Forwarded-For`. A client can forge that header, but this only mislabels its own telemetry. If network scope is ever used for access control, configure trusted proxies first.
- Revisit retention if `watch_sessions` grows enough to slow the analytics queries.
