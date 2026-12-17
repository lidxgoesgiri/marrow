import { afterEach, describe, expect, it, vi } from "vitest";

import { PREFS_BOOT_SCRIPT, THEME_COLOR } from "@/lib/prefs-boot";

function page(saved: object) {
  const meta = {
    content: THEME_COLOR.paper as string,
    setAttribute(name: "content", value: string) {
      this[name] = value;
    },
  };
  const classes = new Set<string>();
  const document = {
    documentElement: {
      classList: {
        add: (c: string) => classes.add(c),
        remove: (c: string) => classes.delete(c),
        contains: (c: string) => classes.has(c),
        toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)),
      },
      dataset: {},
      lang: "en",
      offsetHeight: 0,
    },
    querySelector: (selector: string) => (selector === 'meta[name="theme-color"]' ? meta : null),
  };
  const localStorage = { getItem: () => JSON.stringify(saved), setItem: () => {} };
  return { meta, document, localStorage };
}

afterEach(() => vi.unstubAllGlobals());

describe("browser toolbar color", () => {
  it("follows a saved high-contrast theme before the first paint", () => {
    const { meta, document, localStorage } = page({ theme: "contrast" });
    new Function("document", "localStorage", PREFS_BOOT_SCRIPT)(document, localStorage);
    expect(meta.content).toBe(THEME_COLOR.contrast);
  });

  it("follows the High contrast setting when it is switched", async () => {
    const { meta, document, localStorage } = page({});
    vi.stubGlobal("document", document);
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => run());
    const { setPrefs } = await import("@/lib/prefs");
    setPrefs({ theme: "contrast" });
    expect(meta.content).toBe(THEME_COLOR.contrast);
    setPrefs({ theme: "paper" });
    expect(meta.content).toBe(THEME_COLOR.paper);
  });
});
