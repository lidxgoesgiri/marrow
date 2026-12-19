// Mirror of backend/app/export/: the self-contained HTML study proof and the .ics review file.

import type { RecallSource, SealedAudit } from "@/lib/api/types";
import { cpHead, pyStrip } from "./normalize";
import { REVIEW_DAYS, isoDay, spacedReviews } from "./repair";

const STATUS = {
  mastered: ["✓", "Key terms found"],
  partial: ["◐", "Partly explained"],
  blind_spot: ["△", "Blind spot"],
} as const;
const REASON = {
  ocr_noise_fix: "Handwriting scan fix",
  bilingual_codeswitch: "Indonesian or Spanish word",
  phonetic_match: "Spelled by sound",
  edit_distance: "Small typo",
} as const;
const BAND = {
  well_calibrated: "well calibrated",
  overconfident: "more confident than the recall showed",
  underconfident: "less confident than the recall showed",
} as const;
const CSS =
  "body{font:16px/1.65 'Atkinson Hyperlegible',Verdana,system-ui,sans-serif;color:#18181b;" +
  "background:#fff;max-width:46rem;margin:2rem auto;padding:0 1rem}" +
  "h1{font-size:1.6rem;margin:0}h2{font-size:1.2rem;margin:2rem 0 .5rem;padding-bottom:.25rem;" +
  "border-bottom:2px solid #78716c}table{border-collapse:collapse;width:100%}" +
  "th,td{border:1px solid #78716c;padding:.4rem .6rem;text-align:left;vertical-align:top}" +
  ".score{font-size:1.4rem;font-weight:700;font-variant-numeric:tabular-nums}" +
  ".tag{display:inline-block;border:2px solid #18181b;border-radius:4px;padding:0 .4rem;font-weight:700}" +
  "@media print{body{margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}";
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Python html.escape(text, quote=True). */
const e = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
// Saved results are read back from this device, so even a number is escaped on its way out.
const num = (value: number | null) => e(String(value));
const pad = (n: number) => String(n).padStart(2, "0");

/** Self-contained HTML study proof: no scripts, no external links, prints cleanly. */
export function buildProofHtml(
  sealed: SealedAudit,
  learnerAlias: string | null,
  day: string,
  recallSource?: RecallSource,
): string {
  const { pack, report, repair } = sealed;
  const alias = learnerAlias ? pyStrip(learnerAlias) : "";
  const who = alias ? ` · Learner: ${e(cpHead(alias, 40))}` : "";
  const rows = [
    `<tr><th scope="row">Strict spelling grader</th><td class="score">${num(report.rigid_baseline.score)}%</td></tr>`,
    `<tr><th scope="row">Marrow, spelling-tolerant grader</th><td class="score">${num(report.meaning_score)}%</td></tr>`,
    `<tr><th scope="row">Difference from the strict check</th><td>+${num(report.fairness_recovery_delta)}</td></tr>`,
  ];
  if (recallSource) {
    const labels = { sample: "Original sample", edited: "Edited sample", session: "Session input" };
    rows.push(`<tr><th scope="row">Recall source</th><td>${labels[recallSource]}</td></tr>`);
  }
  if (repair.updated_score !== null) {
    rows.push(
      `<tr><th scope="row">After practice answers</th>` +
        `<td>${num(report.meaning_score)}% to ${num(repair.updated_score)}% ` +
        `(+${num(repair.score_gain)} ${repair.score_gain === 1 ? "point" : "points"})</td></tr>`,
    );
  }
  const calibration = report.calibration;
  rows.push(
    `<tr><th scope="row">Confidence check</th><td>Set ${num(calibration.jol_confidence)}% before seeing ` +
      `results: ${e(BAND[calibration.band])}.</td></tr>`,
  );

  const ideas = report.concept_results.map((item) => {
    const [mark, word] = STATUS[item.status];
    const closer = Object.hasOwn(repair.covered, item.concept_id) && repair.covered[item.concept_id].length;
    const after = repair.repaired_ids.includes(item.concept_id)
      ? "✓ Key terms found in a practice answer"
      : closer
        ? "◐ Closer after a practice answer"
        : "No change";
    const quote = item.evidence_quote
      ? `“${e(item.evidence_quote)}”`
      : item.conflict
        ? "Stated against the lesson."
        : "Not in the first recall.";
    return `<tr><td>${e(item.label)}</td><td>${mark} ${word}</td><td>${after}</td><td>${quote}</td></tr>`;
  });
  const rescued = report.rescued_tokens
    .map(
      (t) =>
        `<tr><td>${e(t.learner_token)}</td><td>${e(t.matched_term)}</td><td>${e(String(REASON[t.rescue_reason]))}</td></tr>`,
    )
    .join("");
  const links = (pack.causal_links ?? [])
    .filter((link) => report.causal_links_matched.includes(link.id))
    .map((link) => `<li>${e(link.description)}</li>`)
    .join("");
  const origin =
    sealed.lesson_source === "learner_notes"
      ? "<p>Lesson source: the learner's own notes. Marrow built the answer key from them " +
        "and did not check the notes themselves. Scores show key term coverage. Compare each explanation with the source before relying on it.</p>"
      : "";
  const sample = pack.is_synthetic
    ? '<p><span class="tag">Synthetic sample</span> This lesson is a bundled synthetic example, ' +
      "not real course material.</p>"
    : "";
  // The learner's own calendar day ("2026-12-16"), not the server's or UTC's.
  const [year, month, date] = isoDay(day).split("-");
  const printed = `${date} ${MONTHS[Number(month) - 1]} ${year}`;
  const parts = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    // Opened from disk, the file has no server headers: this keeps scripts and links out.
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>Marrow study proof: ${e(pack.title)}</title><style>${CSS}</style></head><body><main>`,
    `<h1>Marrow study proof</h1><p>${e(pack.title)} · ${e(pack.subject)} · ` +
      `${e(printed)}${who}</p>${sample}${origin}`,
    `<h2>Scores</h2><table><tbody>${rows.join("")}</tbody></table>`,
    '<h2>Key ideas</h2><table><thead><tr><th scope="col">Idea</th>' +
      '<th scope="col">First recall</th><th scope="col">After practice</th>' +
      `<th scope="col">From the first recall</th></tr></thead><tbody>${ideas.join("")}</tbody></table>`,
  ];
  if (rescued) {
    parts.push(
      '<h2>Words matched by Marrow</h2><table><thead><tr><th scope="col">Written</th>' +
        `<th scope="col">Read as</th><th scope="col">Why</th></tr></thead><tbody>${rescued}</tbody></table>`,
    );
  }
  // Both ideas and a linking word in one sentence; the reasoning itself is not checked.
  if (links) parts.push(`<h2>Cause and effect named in one sentence</h2><ul>${links}</ul>`);
  parts.push(
    "<h2>What this proof means</h2><p>Marrow checks whether the key terms of each idea appear in " +
      "the learner's own words. It reads past spelling, handwriting scans, and Indonesian or " +
      "Spanish words. It does not check the reasoning, and practice answers are not stored here. " +
      "It is a study aid, not an official grade.</p>" +
      `<p>Rules ${e(report.rules_version)} · Audit ${e(report.audit_id)}</p></main></body></html>`,
  );
  return parts.join("");
}

function icsText(value: string): string {
  // Drop control characters first: a bare CR, NEL, or Unicode line separator could start a
  // new calendar property in some readers.
  return value
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

/** Split lines longer than 75 octets; continuation lines start with one space. */
function foldLine(line: string): string {
  const pieces: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const code = char.codePointAt(0)!;
    const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (size + width > 75) {
      pieces.push(current);
      current = " ";
      size = 1;
    }
    current += char;
    size += width;
  }
  pieces.push(current);
  return pieces.join("\r\n");
}

const compact = (day: string) => day.replace(/-/g, "");

/** RFC 5545 calendar file with day-3 and day-7 spaced recall reminders. */
export function buildReviewIcs(sealed: SealedAudit, baseDate: string, now: Date): string {
  const reviews = spacedReviews(sealed, baseDate);
  const stamp =
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Marrow//Spaced Review//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  for (const days of REVIEW_DAYS) {
    const steps = reviews
      .filter((r) => r.interval_days === days)
      .map((r) => `- ${r.prompt}`);
    const description =
      "Recall from memory first, then check your notes.\n" +
      (steps.length ? steps : ["- Recall the whole lesson from memory."]).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:marrow-${sealed.report.audit_id}-day${days}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(isoDay(baseDate, days))}`,
      `DTEND;VALUE=DATE:${compact(isoDay(baseDate, days + 1))}`,
      `SUMMARY:${icsText(`Marrow review (day ${days}): ${sealed.pack.title}`)}`,
      `DESCRIPTION:${icsText(description)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map((line) => `${foldLine(line)}\r\n`).join("");
}
