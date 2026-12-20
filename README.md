# Marrow

**Spelling should not cost you the idea.** Marrow is an active-recall studio. It grades whether a recall covers the key ideas of a lesson. A strict spelling check grades the same answer beside it, so you can see both.

[Live demo (no sign-in)](https://marrow-one-alpha.vercel.app) · [Maya's sample](https://marrow-one-alpha.vercel.app/studio?persona=maya) · [Demo video](https://youtu.be/C-hlJg5oCas) · [Rules marrow-v1.20](https://marrow-api.vercel.app/api/v1/health)

## 🎬 Watch the 2-minute demo

[![Marrow demo video, 2 minutes: one answer gets 19% from a strict spelling check and 85% from Marrow](https://img.youtube.com/vi/C-hlJg5oCas/maxresdefault.jpg)](https://youtu.be/C-hlJg5oCas)

English captions, transcript in the video description.

## ⚡ Try it in two minutes

1. Open [Maya's sample](https://marrow-one-alpha.vercel.app/studio?persona=maya). Maya is a synthetic learner. The strict spelling check gives her answer 19% and Marrow gives it 85%. Each of the 6 words Marrow recognized shows why it counted.
2. Below the grades, give the open question a wrong answer: “Glucose splits into two molecules of oxygen.” Marrow replies “Check this idea: your answer goes against the lesson.” and the grade stays at 85%.
3. Now answer in your own words, for example “Glucose breaks down into two molecules of pyruvate.” Marrow shows “After practice 100% (+15 points)”.
4. Turn the network off (DevTools → Offline), reload and grade again. The result is the same.
5. Open **Reading comfort** to switch to Bahasa Indonesia or high contrast, or repeat the steps with the keyboard only.

## 🚧 The barrier

A learner can remember what mitochondria do and still write “mitokndria”. A strict spelling check marks that word wrong. The grade then hides what the learner remembers and which ideas still need practice.

**Before and after, same answer, same answer key.** Maya is a synthetic learner. Her answer is a synthetic transcript of a handwritten note, with the slips a scanner makes.

- **Before:** a strict spelling check gives the answer 19%.
- **After:** Marrow gives the same answer 85%, 66 points above the strict check. It underlines the 6 words it recognized and gives a reason for each. Three of them:
  - “0xygen” read as oxygen (Handwriting scan fix)
  - “mitokndria” read as mitochondria (Spelled by sound)
  - “watr” read as water (Small typo)

See it live in [Maya's sample](https://marrow-one-alpha.vercel.app/studio?persona=maya).

## 🔍 How it works

1. Read a short lesson: a bundled sample or your own notes.
2. Recall it from memory by typing, with a paper photo or by voice.
3. Rate how sure you feel.
4. Compare two grades for the same answer.
5. Practice each open idea in your own words.
6. Review the missed idea on day 3 and day 7.
7. Download an offline study proof: one HTML page with both grades and every recognized word.

The same fixed rules grade in the browser and on a stateless server. Marrow accepts exact matches, word endings, handwriting-scan slips, sound-alike spellings, small typos and a fixed list of Indonesian and Spanish study words. The strict check uses the same answer key but accepts only the exact English spelling, plurals aside. The two grades differ only in how they match words.

## 🚪 Understand, interact, connect

AccessED Hacks names [four doors into the challenge](https://accessed-hacks.devpost.com/). Marrow works on three of them.

- **Understand:** the interface, sample questions and hints come in English and Bahasa Indonesia. Feedback stays plain and quotes the learner's own sentence. Read-aloud reads the page or the feedback.
- **Interact:** a whole session works with the keyboard only. **Reading comfort** offers high contrast (white and yellow on black), three text sizes and the Atkinson Hyperlegible font.
- **Connect:** after the first online visit, grading, practice and downloads work without internet and give the same result. Pages fit narrow phone screens without sideways scrolling. There is no sign-in, and one button erases what Marrow saved on a shared device.

## 🧩 More to try

- Open [Budi's sample](https://marrow-one-alpha.vercel.app/studio?persona=budi). Budi is a synthetic learner who explains Ohm's law with Indonesian words such as “arus” (current) and “hambatan” (resistance). The strict check gives 43% and Marrow gives 92%.
- Download the study proof (one HTML file) and the review calendar for day 3 and day 7.
- Try to game the Ohm's law lesson: paste the lesson, type only key words (“current voltage resistance charge flow”), or write “When the resistance goes up, the curent goes upp”. Marrow gives the pasted lesson no credit, caps the word list and marks the last answer as going against the lesson. Some reworded answers still score high: see Honest limits.
- Read a photo: in the recall step choose **Paper photo**, **Try Maya's sample photo**, then **Read it on this device**. You can correct the transcript before grading. To read photos offline later, choose **Save the photo reader for offline use** once.

## 🧪 Real and synthetic

| Part | Status |
|---|---|
| Both graders, the reason for each recognized word, anti-gaming checks | Real, computed live on every answer |
| Offline grading, practice, HTML proof, `.ics` calendar | Real, on the device |
| Answer key from your own pasted notes | Real, deterministic |
| Photo reading on the device (Tesseract.js) | Real; struggles with joined-up handwriting |
| Photo reading online (Google Gemini) | Real when enabled on the server; asks for consent first |
| Voice dictation and read-aloud (Web Speech API) | Real where the browser supports it |
| Synthetic learners Maya, Budi and Sam, their answers, and the handwriting photo | Synthetic, and labelled as synthetic in the app |

This repository and the demo use no real learner data. There are no accounts and no database. While connected, notes and answers go to the server for grading, and the app does not save them. Lesson titles, scores and review questions stay on the device until the learner erases them. Details: [privacy page](https://marrow-one-alpha.vercel.app/privacy).

## 📊 Claims and evidence

| Claim | Evidence | Check it yourself |
|---|---|---|
| Synthetic learner Maya: strict check 19%, Marrow 85%, 66 points above the strict check; 6 recognized words, each with its reason | [Maya's sample](https://marrow-one-alpha.vercel.app/studio?persona=maya) in the live app | Try it in two minutes, step 1 |
| A wrong practice answer keeps 85%. “Glucose breaks down into two molecules of pyruvate.” gives “After practice 100% (+15 points)”. The missed idea comes back on day 3 and day 7 | [Maya's sample](https://marrow-one-alpha.vercel.app/studio?persona=maya) in the live app | Try it in two minutes, steps 2 and 3 |
| Synthetic learner Budi: strict check 43%, Marrow 92% | [Budi's sample](https://marrow-one-alpha.vercel.app/studio?persona=budi) in the live app | More to try, above |
| 40 of 40 synthetic benchmark cases meet their expected results; none of the 14 anti-gaming cases goes over its score cap | [`docs/eval.md`](docs/eval.md) | `cd backend && uv run python cmd/eval.py` |
| 1114 backend tests, 1065 frontend unit tests and 55 browser tests pass | [`backend/app`](backend/app), [`frontend/src`](frontend/src), [`frontend/e2e`](frontend/e2e) | Verify commands in Run it locally |
| The browser engine gives the same numbers as the server | Parity tests over every benchmark case | `cd frontend && pnpm test` |
| A pasted lesson scores 0%. A recall whose four-word runs mostly come from the lesson, a bare list of key terms, or a topic-only answer is capped at 50%, in the tested phrasings | [Benchmark](docs/eval.md) and [list checks](backend/app/audit/audit_test.py) | More to try, above |
| In our tests, “I don’t know”-style sentences earn no credit even when they name key terms; other ways of saying you are unsure can | [Labelled recalls](backend/evals/challenge_cases.json) | Try “Voltage and current are things I don’t understand, and resistance too.” in the Ohm’s law lesson |
| A backwards relationship in a tested form earns no credit: “more resistance, more current”, “the courts make the laws”, inputs and products swapped | `reversed-physics-*` in the benchmark and the labelled cases | More to try, above |
| Both engines agree on every labelled practice decision and its feedback | [782 labelled cases](backend/evals/challenge_cases.json): 506 practice scenarios and 276 first recalls | `cd backend && uv run pytest app/repair/challenge_test.py` and `cd frontend && pnpm test` |
| The tested 320 × 660 Indonesian view keeps the practice shortcut visible at 130% text, and the hint stays hidden until requested | [Practice and offline checks](frontend/e2e/practice-evidence.spec.ts) | `cd frontend && pnpm build && pnpm test:e2e` |
| Reading aloud asks the next open question and never says the lesson's answer | [`frontend/e2e/practice.spec.ts`](frontend/e2e/practice.spec.ts) | `cd frontend && pnpm build && pnpm test:e2e` |
| No WCAG 2.2 AA violations found by axe in the page, theme, language and width combinations the suite opens. Automated checks do not settle every contrast case | [`frontend/e2e/a11y.spec.ts`](frontend/e2e/a11y.spec.ts) | `cd frontend && pnpm build && pnpm test:e2e` |
| Keyboard-only session from start to download | [`frontend/e2e/keyboard.spec.ts`](frontend/e2e/keyboard.spec.ts) | same |
| Works offline after one visit; no sideways scroll at 320 px with 130% text | [`frontend/e2e/offline.spec.ts`](frontend/e2e/offline.spec.ts) | same |
| Once saved, the photo reader reads Maya's sample photo with the network off, and a failed download shows a message instead of an error | [`frontend/e2e/offline-photo.spec.ts`](frontend/e2e/offline-photo.spec.ts) | same |
| No sideways scroll on any page at 320×568, 360×740, 390×844, 768×1024 and 844×390 in Indonesian at 130% text, and the Reading comfort close buttons stay on screen | [`frontend/e2e/viewport-matrix.spec.ts`](frontend/e2e/viewport-matrix.spec.ts) | same |
| A typed recall and unbuilt notes survive a reload or a trip to the review queue and back, and typed text never reaches `localStorage` | [`frontend/e2e/draft.spec.ts`](frontend/e2e/draft.spec.ts) | same |

## ⚠️ Honest limits

- Marrow matches key terms and simple links between ideas. It does not follow reasoning. A sentence that uses every key term can score 100% without meaning anything (“Glucose dances with oxygen while the mitochondria sing ATP energy songs to carbon dioxide and water at glycolysis parties in the cytoplasm.”), and Marrow can miss a correct idea written in unusual words.
- Marrow catches wrong statements only in tested forms: reversed directions, denied key words, claims called false, swapped roles or products, and a short list of misconceptions per lesson. Other wrong explanations, vague verbs, wrong counts and swapped units can still earn credit.
- The anti-gaming checks cover the tested phrasings and close variants. A copy of the lesson reworded sentence by sentence, hedges in other words, or key terms run together with verbs can still score high.
- For your own notes, the score is key term coverage. A few English and Indonesian checks catch some reversals. Other wrong statements can still earn credit, so compare the meaning with your notes.
- The labelled cases are regression tests, not accuracy on new learners. The strict grader is our own baseline, not a third-party product.
- Marrow has not been tested with screen reader users or with learners who have dyslexia or dysgraphia. It is a study aid, not an official grade.
- Indonesian and Spanish support is a fixed list of study words. On-device photo reading is weak on joined-up handwriting. Marrow always shows the transcript for correction before grading.
- Every limit with its examples: [docs/limits.md](docs/limits.md), also in the app under [Accessibility & limits](https://marrow-one-alpha.vercel.app/limits).

## 💻 Run it locally

```bash
# API (needs uv; it installs Python 3.12)
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000

# Web app (needs Node 22+ and pnpm)
cd frontend
pnpm install
pnpm dev
```

Verify:

```bash
cd backend && uv run ruff check . && uv run pytest && uv run python cmd/eval.py
cd frontend && pnpm lint && pnpm test && pnpm build && pnpm typecheck && pnpm test:e2e
```

More detail: [`backend/README.md`](backend/README.md), [`frontend/README.md`](frontend/README.md).

## 🤝 Event work, credits, and disclosure

- **Event work:** everything in this repository was designed and written during AccessED Hacks, starting 14 December 2026. There is no pre-existing code.
- **AI assistance:** AI coding assistants were used during development to draft code, tests, and copy. All of it was reviewed, tested, and edited by the author. The illustrations and the sample handwriting photo were generated with AI image tools. Grading uses no AI model: every score comes from the deterministic rules described above.
- **AI service in the product:** reading a handwriting photo online is optional and uses Google Gemini, only after the learner agrees. The default reads the photo on the device.
- **Open-source software:** Next.js, React, Tailwind CSS, Radix UI and shadcn/ui, Motion, react-rough-notation, tw-animate-css, cn (MIT); Lucide icons (ISC); class-variance-authority (Apache-2.0); Tesseract.js and its English language data (Apache-2.0); FastAPI, Pydantic (MIT); Starlette, HTTPX, pypdf (BSD-3-Clause); python-multipart (Apache-2.0); cryptography (Apache-2.0 or BSD-3-Clause); Pillow (MIT-CMU); Vitest, Playwright, axe-core, Hypothesis, Ruff, Bandit (dev tools).
- **Font:** Atkinson Hyperlegible by the Braille Institute (SIL Open Font License 1.1).
- **Lessons and sample answers** were written for this project during the event. The illustrations and the handwriting photo were generated for it during the event.

## 📄 License

[MIT](LICENSE)
