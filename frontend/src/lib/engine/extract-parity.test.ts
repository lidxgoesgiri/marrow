import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractStudyPack } from "./extract";

// The same notes and the same expected packs as backend/app/study/study_test.py.
interface Case {
  name: string;
  title: string;
  subject?: string;
  /** Plain text, or [text, times] pieces for inputs too long to write out. */
  raw_text: string | [string, number][];
  expected: unknown;
}

const cases: Case[] = JSON.parse(
  readFileSync(new URL("../../../../backend/app/study/extract_cases.json", import.meta.url), "utf8"),
);

function outcome(c: Case) {
  const raw = typeof c.raw_text === "string" ? c.raw_text : c.raw_text.map(([text, times]) => text.repeat(times)).join("");
  try {
    const { pack, warnings } = extractStudyPack(c.title, raw, c.subject);
    return {
      id: pack.id,
      subject: pack.subject,
      concepts: pack.concepts.map((k) => [
        k.id,
        k.key_terms.map((t) => t.term),
        k.micro_check.prompt,
        k.micro_check.plain_hint,
      ]),
      links: (pack.causal_links ?? []).map((l) => l.id),
      warnings,
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

describe("notes become the same pack as on the server", () => {
  it("has the cases", () => expect(cases.length).toBeGreaterThanOrEqual(20));

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    expect(outcome(c)).toEqual(c.expected);
  });
});
