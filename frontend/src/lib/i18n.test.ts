import { describe, expect, it } from "vitest";

import { MESSAGES } from "@/lib/i18n";

function strings(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

function shape(value: unknown, path = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [path];
  return Object.entries(value).flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k));
}

describe("interface copy", () => {
  it("has no em dash in either language", () => {
    for (const lang of ["en", "id"] as const) {
      const dashed = strings(MESSAGES[lang]).filter(([, text]) => text.includes("—"));
      expect(dashed, lang).toEqual([]);
    }
  });

  it("gives Indonesian every key English has", () => {
    // suiteLabels is filled only where the benchmark's own English labels need a translation.
    const keys = (lang: "en" | "id") => shape(MESSAGES[lang]).filter((k) => !k.startsWith("limits.suiteLabels"));
    expect(keys("id")).toEqual(keys("en"));
  });

  it("counts one word as a word", () => {
    expect(MESSAGES.en.studio.recall.counter(1, "4", "3,000")).toBe("1 word · 4 of 3,000 characters");
    expect(MESSAGES.en.studio.recall.counter(2, "9", "3,000")).toBe("2 words · 9 of 3,000 characters");
  });
});
