"""Self-contained HTML study proof: no scripts, no external links, prints cleanly."""

from datetime import date
from html import escape
from typing import Literal

from app.audit.envelope import SealedAudit

STATUS = {
    "mastered": ("✓", "Key terms found"),
    "partial": ("◐", "Partly explained"),
    "blind_spot": ("△", "Blind spot"),
}
REASON = {
    "ocr_noise_fix": "Handwriting scan fix",
    "bilingual_codeswitch": "Indonesian or Spanish word",
    "phonetic_match": "Spelled by sound",
    "edit_distance": "Small typo",
}
# Month names fixed in English: strftime's %B follows the server's locale.
MONTHS = (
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
)
BAND = {
    "well_calibrated": "well calibrated",
    "overconfident": "more confident than the recall showed",
    "underconfident": "less confident than the recall showed",
}
CSS = (
    "body{font:16px/1.65 'Atkinson Hyperlegible',Verdana,system-ui,sans-serif;color:#18181b;"
    "background:#fff;max-width:46rem;margin:2rem auto;padding:0 1rem}"
    "h1{font-size:1.6rem;margin:0}h2{font-size:1.2rem;margin:2rem 0 .5rem;padding-bottom:.25rem;"
    "border-bottom:2px solid #78716c}table{border-collapse:collapse;width:100%}"
    "th,td{border:1px solid #78716c;padding:.4rem .6rem;text-align:left;vertical-align:top}"
    ".score{font-size:1.4rem;font-weight:700;font-variant-numeric:tabular-nums}"
    ".tag{display:inline-block;border:2px solid #18181b;border-radius:4px;padding:0 .4rem;font-weight:700}"
    "@media print{body{margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}}"
)


def _e(text: str) -> str:
    return escape(text, quote=True)


RecallSource = Literal["sample", "edited", "session"]
SOURCE_LABELS = {"sample": "Original sample", "edited": "Edited sample", "session": "Session input"}


def build_proof_html(
    sealed: SealedAudit,
    learner_alias: str | None,
    day: date,
    recall_source: RecallSource | None = None,
) -> str:
    pack, report, repair = sealed.pack, sealed.report, sealed.repair
    rigid = report.rigid_baseline.score
    who = (
        f" · Learner: {_e(learner_alias.strip()[:40])}"
        if learner_alias and learner_alias.strip()
        else ""
    )
    rows = [
        f'<tr><th scope="row">Strict spelling grader</th><td class="score">{rigid}%</td></tr>',
        f'<tr><th scope="row">Marrow, spelling-tolerant grader</th><td class="score">{report.meaning_score}%</td></tr>',
        f'<tr><th scope="row">Difference from the strict check</th><td>+{report.fairness_recovery_delta}</td></tr>',
    ]
    if recall_source is not None:
        rows.append(
            f'<tr><th scope="row">Recall source</th><td>{SOURCE_LABELS[recall_source]}</td></tr>'
        )
    if repair.updated_score is not None:
        rows.append(
            f'<tr><th scope="row">After practice answers</th>'
            f"<td>{report.meaning_score}% to {repair.updated_score}% "
            f"(+{repair.score_gain} {'point' if repair.score_gain == 1 else 'points'})</td></tr>"
        )
    calibration = report.calibration
    rows.append(
        f'<tr><th scope="row">Confidence check</th><td>Set {calibration.jol_confidence}% before seeing '
        f"results: {_e(BAND[calibration.band])}.</td></tr>"
    )

    ideas = []
    for item in report.concept_results:
        mark, word = STATUS[item.status]
        if item.concept_id in repair.repaired_ids:
            after = "✓ Key terms found in a practice answer"
        elif repair.covered.get(item.concept_id):
            after = "◐ Closer after a practice answer"
        else:
            after = "No change"
        if item.evidence_quote:
            quote = f"“{_e(item.evidence_quote)}”"
        elif item.conflict:
            quote = "Stated against the lesson."
        else:
            quote = "Not in the first recall."
        ideas.append(
            f"<tr><td>{_e(item.label)}</td><td>{mark} {word}</td><td>{after}</td><td>{quote}</td></tr>"
        )

    rescued = "".join(
        f"<tr><td>{_e(t.learner_token)}</td><td>{_e(t.matched_term)}</td><td>{REASON[t.rescue_reason]}</td></tr>"
        for t in report.rescued_tokens
    )
    links = "".join(
        f"<li>{_e(link.description)}</li>"
        for link in pack.causal_links
        if link.id in report.causal_links_matched
    )
    if sealed.lesson_source == "learner_notes":
        origin = (
            "<p>Lesson source: the learner's own notes. Marrow built the answer key from them "
            "and did not check the notes themselves. Scores show key term coverage. Compare each explanation with the source before relying on it.</p>"
        )
    else:
        origin = ""
    sample = (
        '<p><span class="tag">Synthetic sample</span> This lesson is a bundled synthetic example, '
        "not real course material.</p>"
        if pack.is_synthetic
        else ""
    )
    parts = [
        '<!doctype html><html lang="en"><head><meta charset="utf-8">',
        # Opened from disk, the file has no server headers: this keeps scripts and links out.
        '<meta http-equiv="Content-Security-Policy" '
        "content=\"default-src 'none'; style-src 'unsafe-inline'\">",
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>Marrow study proof: {_e(pack.title)}</title><style>{CSS}</style></head><body><main>",
        f"<h1>Marrow study proof</h1><p>{_e(pack.title)} · {_e(pack.subject)} · "
        f"{day.day:02d} {MONTHS[day.month - 1]} {day.year}{who}</p>{sample}{origin}",
        f"<h2>Scores</h2><table><tbody>{''.join(rows)}</tbody></table>",
        '<h2>Key ideas</h2><table><thead><tr><th scope="col">Idea</th>'
        '<th scope="col">First recall</th><th scope="col">After practice</th>'
        '<th scope="col">From the first recall</th></tr></thead>'
        f"<tbody>{''.join(ideas)}</tbody></table>",
    ]
    if rescued:
        parts.append(
            '<h2>Words matched by Marrow</h2><table><thead><tr><th scope="col">Written</th>'
            f'<th scope="col">Read as</th><th scope="col">Why</th></tr></thead><tbody>{rescued}</tbody></table>'
        )
    if links:
        # Both ideas and a linking word in one sentence; the reasoning itself is not checked.
        parts.append(f"<h2>Cause and effect named in one sentence</h2><ul>{links}</ul>")
    parts.append(
        "<h2>What this proof means</h2><p>Marrow checks whether the key terms of each idea appear in "
        "the learner's own words. It reads past spelling, handwriting scans, and Indonesian or "
        "Spanish words. It does not check the reasoning, and practice answers are not stored here. "
        "It is a study aid, not an official grade.</p>"
        f"<p>Rules {_e(report.rules_version)} · Audit {_e(report.audit_id)}</p></main></body></html>"
    )
    return "".join(parts)
