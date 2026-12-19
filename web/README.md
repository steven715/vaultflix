# Vaultflix web

React 19 + TypeScript SPA (Vite, Tailwind 4, hls.js). In the running stack it is built into the nginx image (`nginx/Dockerfile`), so `task up` is how changes reach `localhost:3000`.

Before changing anything under `src/`, read [`docs/conventions/frontend.md`](../docs/conventions/frontend.md). For WebSocket code, also read [`docs/conventions/websocket.md`](../docs/conventions/websocket.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload. `/api` is proxied to nginx on `localhost:3000`, so start the stack first (`task up`) |
| `npm test` | vitest (also part of `task verify`) |
| `npm run lint` | eslint (also part of `task verify`) |
| `npm run build` | `tsc -b` + production bundle |

Run `task verify` from the repo root before pushing. It runs the same checks together with the Go side.

## Layout

| Path | Contents |
|---|---|
| `src/api/` | axios client (unwraps `{data}` in one interceptor), one module per resource, and `ErrorCode` (kept in sync with the backend by a test) |
| `src/pages/`, `src/pages/admin/` | Route-level pages; admin pages render inside `AdminLayout` |
| `src/components/`, `src/components/admin/` | Shared UI; admin-only components live in `admin/` |
| `src/hooks/` | Data hooks (`useRemoteResource`, `usePagedList`, `useJob`, `useStreamSource`, …) |
| `src/lib/` | Framework-free logic with unit tests: Stream Source and HLS error classification, Job progress, dates, clipboard |
| `src/contexts/` | Auth, Toast and WebSocket providers (context and provider in separate files) |
| `src/types/` | API types, mirroring the backend models |
| `src/test/` | Test helpers: `renderWithRouter`, `wsHarness`, global setup |
