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

Set `NEXT_PUBLIC_API_BASE` to the API's origin (in production: `https://marrow-api.vercel.app`).
Grading does not wait for it: the result is computed in the browser first, and the API adds a
signed copy in the background.

## Check it

```bash
pnpm lint                 # run pnpm typecheck after a first pnpm build: it needs Next's generated types
pnpm test         # engine parity with the backend on every benchmark case
pnpm test:e2e     # needs `pnpm build`; starts the API and a static server itself
```

The end-to-end suite covers a keyboard-only session, WCAG 2.2 AA checks with axe on every route in
both color themes and both languages (English and Indonesian), the language switch, the three
sample learners on the home page, reduced motion, offline grading through the service worker, no
sideways scrolling at 320 px with 130% text, a viewport matrix from 320×568 to 844×390 in
Indonesian at 130% text, drafts that survive a reload, and reading a photo on the device without
sending it anywhere. The test server sends the same security headers as production (`vercel.json`), so the
whole suite runs under the real Content-Security-Policy.

## Layout

- `src/app`: pages (`/`, `/studio`, `/review`, `/limits`).
- `src/components`: UI, built on shadcn/ui and Radix primitives.
- `src/lib/engine`: the offline grading engine, kept identical to `backend/app/normalize`,
  `backend/app/audit`, `backend/app/repair` (practice answers), `backend/app/study` (answer keys
  from your own notes) and `backend/app/export` (study proof and calendar).
- `src/lib/demo/data`: copies of the bundled synthetic lessons (`pnpm sync:demo`).
- `scripts`: copies the on-device OCR files into `public/ocr` and writes the service worker.
