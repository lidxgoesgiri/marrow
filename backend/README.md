# Marrow API

Stateless FastAPI service that grades a learner's recall for understanding, not spelling or handwriting. It runs the same answer key through two graders and returns both scores:

- **Strict grader (before):** accepts only the answer key's exact English spelling, like a typical auto-grader.
- **Marrow (after):** also accepts handwriting-OCR slips, Indonesian and Spanish words, sound-alike spellings, and small typos, and names the reason for every word it accepts.

No accounts, no database, no stored learner data. Results go back to the browser in an HMAC-signed envelope that the browser sends back for micro-repair and exports. The web app runs the same grading rules offline, so studying never depends on this server.

## Run locally

Requires [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 if needed).

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Interactive API docs: http://localhost:8000/api/docs

## Verify

```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest                                # unit, API, property-based, contract and benchmark tests
uv run bandit -c pyproject.toml -r app cmd   # security lint
uv run python cmd/eval.py                    # fairness benchmark -> evals/benchmark_report.json, ../docs/eval.md
uv run python cmd/export_openapi.py          # regenerate ../api/openapi.yaml after changing a model
```

## Endpoints (`/api/v1`)

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness, grading rules version, server OCR status |
| `GET /demo` | Three bundled lessons and three labelled synthetic learners |
| `POST /study-packs/extract` | Build an answer key from pasted notes, a `.txt` file, or a text PDF |
| `POST /ocr/transcribe` | Strip photo metadata; optional server OCR, otherwise the browser reads the photo |
| `POST /audits` | Strict grader vs. Marrow, rescued words, blind spots, confidence check |
| `POST /audits/repair` | Check micro-repair answers for blind spots, schedule day-3 and day-7 review |
| `POST /exports/proof-html` | Offline HTML study proof (under 15 KB, no scripts or external links) |
| `POST /exports/spaced-ics` | Day-3 and day-7 review reminders as an `.ics` calendar file |

The contract is in [`../api/openapi.yaml`](../api/openapi.yaml). It is generated from the code, and a test fails if it drifts. Errors use RFC 9457 `application/problem+json` with a stable `code`.

## How grading works

1. Text is split into words, accents are folded, and plural endings are ignored. Function words in English, Indonesian, and Spanish are skipped.
2. Each key term of each concept is searched for. The strict grader needs the exact term or one of its listed English aliases. Marrow also accepts:
   - handwriting-OCR confusions (`0`/`o`, `1`/`l`, `|`/`l`, `rn`/`m`);
   - words from a curated Indonesian and Spanish lexicon (`arus` → current, `agua` → water);
   - sound-alike spellings (`mitokndria` → mitochondria);
   - small typos, scaled to word length. A typo must keep the first letter (or swap the first two), so `increases` never counts as `decreases`. Words of 3 letters or less (`atp`, `co2`) need an exact match or an OCR fix.
3. The meaning score is the weighted share of key terms found. A concept is mastered, partial, or a blind spot.
4. Anti-gaming caps apply to both graders: under 4 real words or copied lesson text (including pasted text padded or cut into pieces) are capped at 15, and keyword lists without any explanation are capped at 50.

`docs/eval.md` lists 26 labelled synthetic cases across five suites, from dyslexic spelling to copied text, with their results.

## Configuration

See [`.env.example`](.env.example). Hosted deployments must set `HMAC_SECRET` (32+ characters), or the app refuses to start. Server OCR is off unless `MARROW_OCR_PROVIDER=gemini` and a key are set.

## Deploy (Vercel)

Create a Vercel project with **Root Directory** `backend/`. Vercel detects the FastAPI app in `app/main.py` and installs from `pyproject.toml`. Set `HMAC_SECRET` and `MARROW_CORS_ORIGINS` in the project's environment variables.

## Limits

- Grading checks whether the key ideas appear in the learner's own words. It does not check that every relationship is stated correctly, so it is a study aid, not an official grade.
- The bilingual lexicon covers the bundled science and civics topics plus common words. Indonesian and Spanish words that are also English words (such as Indonesian *air*, "water") are left out on purpose.
- Rate limits are kept in memory per server instance.
