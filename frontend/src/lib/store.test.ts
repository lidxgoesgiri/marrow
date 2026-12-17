import { afterEach, describe, expect, it, vi } from "vitest";

const today = "2026-12-17";
const review = {
  concept_id: "glycolysis",
  label: "Glycolysis splits glucose",
  prompt: "What happens to glucose?",
  interval_days: 3,
  due_date: "2026-12-16",
  done: false,
};
const session = {
  id: "s1",
  savedAt: "2026-12-13T08:00:00.000Z",
  packId: "biology-respiration",
  packTitle: "Cellular respiration",
  rigidScore: 19,
  meaningScore: 85,
  updatedScore: null,
  reviews: [review],
};

/** Loads a fresh copy of the store over a browser whose saved device data is `stored`. */
async function storeOver(stored: unknown) {
  vi.resetModules();
  const items = new Map([["marrow.device", JSON.stringify(stored)]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  });
  const store = await import("@/lib/store");
  // Any write goes through the same read every page starts with.
  store.removeSession("none");
  return { store, saved: JSON.parse(items.get("marrow.device")!) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved device data", () => {
  it.each([
    ["profiles is null", { profile: "Guest learner", profiles: null }],
    ["profiles is a list", { profile: "Guest learner", profiles: [[session]] }],
    ["a profile is not a list", { profile: "Guest learner", profiles: { "Guest learner": "x" } }],
    ["a session is null", { profile: "Guest learner", profiles: { "Guest learner": [null, session] } }],
    ["a session has no reviews", { profile: "Guest learner", profiles: { "Guest learner": [{ ...session, reviews: undefined }] } }],
    ["a review is null", { profile: "Guest learner", profiles: { "Guest learner": [{ ...session, reviews: [null] }] } }],
    ["a date is not a date", { profile: "Guest learner", profiles: { "Guest learner": [{ ...session, savedAt: "soon" }] } }],
    ["a title is an object", { profile: "Guest learner", profiles: { "Guest learner": [{ ...session, packTitle: {} }] } }],
    ["the profile name is missing", { profiles: { "Guest learner": [session] } }],
  ])("when %s, every page still has data it can read", async (_, stored) => {
    const { store, saved } = await storeOver(stored);
    expect(saved.profile).toEqual(expect.any(String));
    expect(() => store.dueReviews(saved, today)).not.toThrow();
    expect(store.countSessions(saved)).toEqual(expect.any(Number));
    for (const s of store.activeSessions(saved)) {
      expect(Number.isNaN(Date.parse(s.savedAt))).toBe(false);
      expect(s.packTitle).toEqual(expect.any(String));
      for (const r of s.reviews) expect(r.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("keeps the sessions that are intact next to a damaged one", async () => {
    const { store, saved } = await storeOver({
      profile: "Guest learner",
      profiles: { "Guest learner": [null, session, { id: "broken" }], Ana: [session] },
    });
    expect(store.activeSessions(saved)).toEqual([session]);
    expect(saved.profiles.Ana).toEqual([session]);
    expect(store.dueReviews(saved, today)).toHaveLength(1);
  });
});

/** A Storage stand-in whose saved keys are its own enumerable keys, as in a browser. */
function fakeStorage(entries: Record<string, string>) {
  const items: Record<string, string> = { ...entries };
  Object.defineProperties(items, {
    getItem: { value: (key: string) => (key in items ? items[key] : null) },
    setItem: { value: (key: string, value: string) => (items[key] = value) },
    removeItem: { value: (key: string) => delete items[key] },
  });
  return items;
}

describe("erasing the device", () => {
  it("also drops this tab's unfinished session", async () => {
    vi.resetModules();
    vi.doMock("@/lib/prefs", () => ({ resetPrefs: () => {} }));
    const local = fakeStorage({ "marrow.device": "{}", "marrow.prefs": "{}", other: "kept" });
    const tab = fakeStorage({ "marrow.draft": "{}" });
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", tab);
    const { wipeDevice } = await import("@/lib/store");
    wipeDevice();
    expect(Object.keys(local)).toEqual(["other"]);
    expect(Object.keys(tab)).toEqual([]);
    vi.doUnmock("@/lib/prefs");
  });
});
