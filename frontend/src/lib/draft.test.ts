import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftSession } from "@/lib/draft";

const session: DraftSession = {
  step: 2,
  readTab: "samples",
  lesson: { source: "bundled", packId: "biology-respiration" },
  sample: null,
  method: "paper_photo",
  text: "glucose and oxygen go in",
  notesTitle: "",
  notesText: "",
  notesBuilt: null,
  jol: null,
  sessionId: null,
  savedId: null,
  repairs: [],
};

/** A fresh draft module over a tab whose sessionStorage holds `stored`. */
async function draftOver(stored: Record<string, string> = {}) {
  vi.resetModules();
  const items = new Map(Object.entries(stored));
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
  return { draft: await import("@/lib/draft"), items };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("session draft", () => {
  it("keeps a session with typed work and reads it back", async () => {
    const { draft } = await draftOver();
    draft.publishDraft(session, true);
    const saved = draft.readDraft();
    expect(saved).toMatchObject({ ...session, answers: {}, proofName: "" });
    expect(Number.isNaN(Date.parse(saved!.savedAt))).toBe(false);
  });

  it("stores nothing while nothing is typed, and drops a draft once its work is gone", async () => {
    const { draft, items } = await draftOver();
    draft.publishDraft(session, false);
    expect(items.size).toBe(0);
    draft.publishDraft(session, true);
    draft.publishDraft({ ...session, text: "" }, false);
    expect(draft.readDraft()).toBeNull();
  });

  it("counts a typed practice answer or proof name as work", async () => {
    const { draft } = await draftOver();
    draft.publishDraft(session, false);
    draft.saveDraftAnswer("glycolysis", "glucose splits");
    expect(draft.readDraft()?.answers).toEqual({ glycolysis: "glucose splits" });
    expect(draft.draftAnswer("glycolysis")).toBe("glucose splits");
    draft.saveDraftAnswer("glycolysis", "");
    expect(draft.readDraft()).toBeNull();
    draft.saveDraftProofName("Maya");
    expect(draft.readDraft()?.proofName).toBe("Maya");
  });

  it("continues with the answers of the draft it resumes, or none for a new session", async () => {
    const { draft } = await draftOver();
    draft.publishDraft(session, true);
    draft.saveDraftAnswer("glycolysis", "glucose splits");
    const saved = draft.readDraft()!;
    draft.beginDraft(null);
    expect(draft.draftAnswer("glycolysis")).toBe("");
    draft.beginDraft(saved);
    expect(draft.draftAnswer("glycolysis")).toBe("glucose splits");
  });

  it("clears everything on Start over", async () => {
    const { draft, items } = await draftOver();
    draft.publishDraft(session, true);
    draft.saveDraftProofName("Maya");
    draft.clearDraft();
    expect(items.size).toBe(0);
    expect(draft.draftProofName()).toBe("");
    draft.saveDraftAnswer("glycolysis", "typed after the wipe");
    expect(items.size).toBe(0);
  });

  it("ignores a damaged or older draft instead of breaking the studio", async () => {
    for (const bad of ["{", "[]", JSON.stringify({ ...session, step: 7 }), JSON.stringify({ step: 2 })]) {
      const { draft } = await draftOver({ "marrow.draft": bad });
      expect(draft.readDraft()).toBeNull();
    }
  });

  it("keeps working when storage is blocked", async () => {
    vi.resetModules();
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
      removeItem: () => {},
    });
    const draft = await import("@/lib/draft");
    expect(() => draft.publishDraft(session, true)).not.toThrow();
    expect(draft.readDraft()).toBeNull();
  });
});
