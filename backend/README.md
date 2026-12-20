# Marrow API

Stateless FastAPI service that checks a learner's recall against the key ideas of a lesson, not its spelling or handwriting. It runs the same answer key through two graders and returns both scores:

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
| `POST /ocr/transcribe` | Strip photo metadata; optional server OCR (the request must carry `consent=true`), otherwise the browser reads the photo |
| `POST /audits` | Strict grader vs. Marrow, rescued words, blind spots, confidence check |
| `POST /audits/repair` | Check micro-repair answers for blind spots, schedule day-3 and day-7 review |
| `POST /exports/proof-html` | Offline HTML study proof (under 15 KB, no scripts or external links) |
| `POST /exports/spaced-ics` | Day-3 and day-7 review reminders as an `.ics` calendar file |

The contract is in [`../api/openapi.yaml`](../api/openapi.yaml). It is generated from the code, and a test fails if it drifts. Errors use RFC 9457 `application/problem+json` with a stable `code`.

## How grading works

1. Text is split into words, accents are folded, and plural and `-ing`/`-ed`/`-ies` endings are ignored. Function words in English, Indonesian, and Spanish are skipped. Sentences in which the learner says they do not know are set aside before grading.
2. Each key term of each concept is searched for. The strict grader needs the exact term or one of its listed English aliases. Marrow also accepts:
   - handwriting-OCR confusions (`0`/`o`, `1`/`l`, `|`/`l`, `rn`/`m`);
   - words from a curated Indonesian and Spanish lexicon (`arus` → current, `agua` → water);
   - sound-alike spellings (`mitokndria` → mitochondria);
   - small typos, scaled to word length. A typo must keep the first letter (or swap the first two), so `increases` never counts as `decreases`. Words of 3 letters or less (`atp`, `co2`) need an exact match or an OCR fix.
3. The meaning score is the weighted share of key terms found. A concept is mastered, partial, or a blind spot.
4. Anti-gaming caps apply to both graders: under 4 real words are capped at 15; copied lesson text (including pasted text padded with filler words or cut into pieces) earns no idea and scores 0; a recall whose four-word runs mostly come from the lesson text is capped at 50; keyword lists without any explanation, including terms chained with "and" or "+", a long run of terms with no small words between them, and answers that say they list words, are capped at 50.
5. A wrong statement earns nothing for its idea only in set forms: a backwards direction word within a few words of a key term (also misspelled: "incrase", "upp"), a key term denied in the same clause ("glucose is never split"), and short misconception lists written for the bundled lessons. A negation elsewhere in the sentence does not switch these checks off.

`docs/eval.md` lists 40 labelled synthetic cases across five suites, from dyslexic spelling to copied text, with their results. `evals/challenge_cases.json` holds 782 more labelled practice and recall cases that the browser engine must reproduce exactly.

## Configuration

See [`.env.example`](.env.example). Hosted deployments must set `HMAC_SECRET` (32+ characters), or the app refuses to start; a secret shorter than that stops it anywhere, and leaving it unset locally signs with a random per-process key and logs a warning. Server OCR is off unless `MARROW_OCR_PROVIDER=gemini` and a key are set. A learner's own key in `X-Gemini-Key` is refused unless `MARROW_ALLOW_BYOK=true`.

Uploads are capped at 4 MB (the whole request at 4.25 MB, chunked requests included) and are kept in memory, never in a temporary file. PDF reading stops once it has 8,000 characters of notes or after about 3 seconds of CPU time.

## Deploy (Vercel)

Create a Vercel project with **Root Directory** `backend/`. Vercel detects the FastAPI app in `app/main.py` and installs from `pyproject.toml`. Set `HMAC_SECRET` and `MARROW_CORS_ORIGINS` in the project's environment variables.

## Limits

- Grading checks whether the key ideas appear in the learner's own words. It does not check that every relationship is stated correctly, so it is a study aid, not an official grade.
- The bilingual lexicon covers the bundled science and civics topics plus common words. An Indonesian word that is also an English word (*air*, "water") counts only inside an Indonesian sentence.
- Practice answers for all sixteen bundled ideas are checked against hand-written rules for how the terms fit together. A correct answer in wording the rules do not cover can stay open.
- Rate limits are kept in memory per server instance.
