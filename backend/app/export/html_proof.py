"""Self-contained HTML study proof: no scripts, no external links, prints cleanly."""

from datetime import datetime
from html import escape

from app.audit.envelope import SealedAudit

STATUS = {
    "mastered": ("✓", "Mastered"),
    "partial": ("◐", "Partly explained"),
    "blind_spot": ("△", "Blind spot"),
}
REASON = {
    "ocr_noise_fix": "Handwriting scan fix",
    "bilingual_codeswitch": "Indonesian or Spanish word",
    "phonetic_match": "Spelled by sound",
    "edit_distance": "Small typo",
}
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


def build_proof_html(sealed: SealedAudit, learner_alias: str | None, generated_at: datetime) -> str:
    pack, report, repair = sealed.pack, sealed.report, sealed.repair
    rigid = report.rigid_baseline.score
    who = (
        f" · Learner: {_e(learner_alias.strip()[:40])}"
        if learner_alias and learner_alias.strip()
        else ""
    )
    rows = [
        f'<tr><th scope="row">Strict spelling grader</th><td class="score">{rigid}%</td></tr>',
        f'<tr><th scope="row">Marrow meaning score</th><td class="score">{report.meaning_score}%</td></tr>',
        f'<tr><th scope="row">Points restored by fair reading</th><td>+{report.fairness_recovery_delta}</td></tr>',
    ]
    if repair.updated_score is not None:
        rows.append(
            f'<tr><th scope="row">After micro-repair</th>'
            f"<td>{report.meaning_score}% to {repair.updated_score}%</td></tr>"
        )
    calibration = report.calibration
    rows.append(
        f'<tr><th scope="row">Confidence check</th><td>Set {calibration.jol_confidence}% before seeing '
        f"results: {_e(BAND[calibration.band])}.</td></tr>"
    )

    ideas = []
    for item in report.concept_results:
        status = item.status
        if item.concept_id in repair.repaired_ids:
            status = "mastered"
        mark, word = STATUS[status]
        if item.concept_id in repair.repaired_ids:
            word += " after repair"
        quote = f"“{_e(item.evidence_quote)}”" if item.evidence_quote else "Not in the recall."
        ideas.append(f"<tr><td>{_e(item.label)}</td><td>{mark} {word}</td><td>{quote}</td></tr>")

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
            "and did not check the notes themselves.</p>"
        )
    else:
        origin = ""
    sample = (
        '<p><span class="tag">Synthetic sample</span> This lesson and recall are a bundled synthetic '
        "example. No real learner data.</p>"
        if pack.is_synthetic
        else ""
    )
    parts = [
        '<!doctype html><html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>Marrow study proof: {_e(pack.title)}</title><style>{CSS}</style></head><body><main>",
        f"<h1>Marrow study proof</h1><p>{_e(pack.title)} · {_e(pack.subject)} · "
        f"{generated_at:%d %B %Y}{who}</p>{sample}{origin}",
        f"<h2>Scores</h2><table><tbody>{''.join(rows)}</tbody></table>",
        '<h2>Key ideas</h2><table><thead><tr><th scope="col">Idea</th><th scope="col">Status</th>'
        f'<th scope="col">In the learner\'s words</th></tr></thead><tbody>{"".join(ideas)}</tbody></table>',
    ]
    if rescued:
        parts.append(
            '<h2>Words Marrow read fairly</h2><table><thead><tr><th scope="col">Written</th>'
            f'<th scope="col">Read as</th><th scope="col">Why</th></tr></thead><tbody>{rescued}</tbody></table>'
        )
    if links:
        parts.append(f"<h2>Cause and effect explained</h2><ul>{links}</ul>")
    parts.append(
        "<h2>What this proof means</h2><p>Marrow checks whether the key ideas of a lesson appear in "
        "the learner's own words. It forgives spelling, handwriting scans, and Indonesian or Spanish "
        "words. It is a study aid, not an official grade.</p>"
        f"<p>Rules {_e(report.rules_version)} · Audit {_e(report.audit_id)}</p></main></body></html>"
    )
    return "".join(parts)
