import { describe, expect, it } from "vitest";
import type { SealedAudit } from "@/lib/api/types";
import { applyRepairs, auditRecall, buildProofHtml, buildReviewIcs, findPack, personas } from "./index";

const NOW = new Date(Date.UTC(2026, 11, 14, 10, 30));

function sealedFor(personaId: string): SealedAudit {
  const persona = personas().find((p) => p.id === personaId)!;
  const pack = findPack(persona.study_pack_id)!;
  const report = auditRecall(pack, persona.recall_text, persona.channel, persona.jol_confidence);
  const repair = { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] };
  return { pack, lesson_source: "bundled", report, repair };
}

describe("HTML study proof", () => {
  it("escapes a tampered saved score", () => {
    const sealed = sealedFor("maya");
    const tampered = { ...sealed, report: { ...sealed.report, meaning_score: "<img src=x>" as unknown as number } };
    expect(buildProofHtml(tampered, null, "2026-12-14")).not.toContain("<img");
  });

  it("is small, self-contained and escaped", () => {
    const html = buildProofHtml(sealedFor("maya"), "<script>alert(1)</script>", "2026-12-14");
    expect(new TextEncoder().encode(html).length).toBeLessThan(15_000);
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    // No links out; the CSP meta tag itself says "http-equiv".
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).toContain("Synthetic sample");
    expect(html).toContain("Difference from the strict check");
    expect(buildProofHtml(sealedFor("maya"), null, "2026-12-14", "edited")).toContain(
      "Recall source</th><td>Edited sample",
    );
    expect(html).toContain("85%");
    expect(html).toContain("19%");
    expect(html).toContain("14 December 2026");
  });

  it("blocks scripts, names linked ideas honestly and rejects a malformed day", () => {
    const html = buildProofHtml(sealedFor("maya"), null, "2026-12-14");
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    );
    expect(html).not.toContain("Cause and effect explained");
    expect(html).toContain("<h2>Cause and effect named in one sentence</h2>");
    expect(() => buildProofHtml(sealedFor("maya"), null, "2026-13-01")).toThrow();
  });

  it("shows mastery after a repair", () => {
    const { sealed } = applyRepairs(sealedFor("maya"), [
      { concept_id: "glycolysis", answer_text: "glucose is split in the sitoplasm, glycolisis" },
    ]);
    const html = buildProofHtml(sealed, null, "2026-12-14");
    expect(html).toContain("85% to 100% (+15 points)");
    expect(html).toContain("Key terms found in a practice answer");
  });
});

describe("spaced review calendar", () => {
  const ics = buildReviewIcs(sealedFor("sam"), "2026-12-14", NOW);

  it("uses CRLF lines of at most 75 octets and two all-day events", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of ics.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261217");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261221");
    expect(ics).toContain("DTSTAMP:20261214T103000Z");
  });

  it("escapes text and strips control characters", () => {
    expect(ics.replace(/\r\n /g, "")).toContain("Checks and balances in a democracy");
    const sealed = sealedFor("sam");
    const hostile = { ...sealed, pack: { ...sealed.pack, title: "Civics\rBEGIN:VALARM\r\nACTION:AUDIO" } };
    const lines = buildReviewIcs(hostile, "2026-12-14", NOW).split("\r\n");
    expect(lines.some((l) => l.startsWith("BEGIN:VALARM") || l.startsWith("ACTION:"))).toBe(false);
    // NEL and the Unicode line separators end a line in some calendar readers, as in the server copy.
    const unicode = { ...sealed, pack: { ...sealed.pack, title: "Civics\u0085A\u2028B\u2029C" } };
    expect(buildReviewIcs(unicode, "2026-12-14", NOW)).toContain("CivicsABC");
  });

  it("rejects a malformed day", () => {
    expect(() => buildReviewIcs(sealedFor("sam"), "2026-02-30", NOW)).toThrow();
  });
});

describe("HTML study proof wording", () => {
  it("says a backwards idea was stated the other way round, and prints the given day", () => {
    const pack = findPack("physics-ohms-law")!;
    const report = auditRecall(pack, "Less resistance means less current.", "keyboard", 50);
    const repair = { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] };
    const html = buildProofHtml({ pack, lesson_source: "bundled", report, repair }, null, "2026-12-16");
    expect(html).toContain("Stated against the lesson.");
    expect(html).toContain("16 December 2026");
    expect(html).not.toContain("lesson and recall are");
  });
});
