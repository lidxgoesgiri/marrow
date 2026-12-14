# Marrow web app

The learner-facing app: read a lesson, recall it by keyboard, paper photo, or voice, rate your
confidence, then compare a strict spelling grader with Marrow's reading for meaning and fix the
gaps right away.

It is a static Next.js export. The same grading rules as the API run in the browser
(`src/lib/engine`), so a session never stops when the connection drops. A service worker caches the
app after the first visit.

## Run it

```bash
pnpm install
pnpm dev          # http://localhost:3000, expects the API on :8000 (see .env.development.local)
pnpm build        # static export in out/, plus out/sw.js
```

Set `NEXT_PUBLIC_API_BASE` to point at the API in development. Without it, the app calls `/api/v1`
on its own origin, which the production host rewrites to the API.

## Check it

```bash
pnpm typecheck && pnpm lint
pnpm test         # engine parity with the backend on every benchmark case
pnpm test:e2e     # needs `pnpm build`; starts the API and a static server itself
```

The end-to-end suite covers a keyboard-only session, WCAG 2.2 AA checks with axe on every page and
both color themes, offline grading through the service worker, no sideways scrolling at 320 px with
130% text, and reading a photo on the device without sending it anywhere.

## Layout

- `src/app`: pages (`/`, `/studio`, `/review`, `/limits`).
- `src/components`: UI, built on shadcn/ui and Radix primitives.
- `src/lib/engine`: the offline grading engine, kept identical to `backend/app/normalize` and
  `backend/app/audit`.
- `src/lib/demo/data`: copies of the bundled synthetic lessons (`pnpm sync:demo`).
- `scripts`: copies the on-device OCR files into `public/ocr` and writes the service worker.
