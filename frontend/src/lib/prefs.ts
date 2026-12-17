"use client";

import { useSyncExternalStore } from "react";
import { PREFS_KEY, THEME_COLOR } from "@/lib/prefs-boot";

export type Theme = "paper" | "contrast";
export type TextSize = "100" | "115" | "130";
export type FontChoice = "atkinson" | "system";
export type Locale = "en" | "id";

export interface Prefs {
  theme: Theme;
  text: TextSize;
  font: FontChoice;
  lang: Locale;
}

export const DEFAULT_PREFS: Prefs = { theme: "paper", text: "100", font: "atkinson", lang: "en" };

let current: Prefs = DEFAULT_PREFS;
let loaded = false;
const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      theme: saved.theme === "contrast" ? "contrast" : "paper",
      text: saved.text === "115" || saved.text === "130" ? saved.text : "100",
      font: saved.font === "system" ? "system" : "atkinson",
      lang: saved.lang === "id" ? "id" : "en",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function apply(p: Prefs) {
  const root = document.documentElement;
  const nextDark = p.theme === "contrast";
  const themeChanged = root.classList.contains("dark") !== nextDark;
  if (themeChanged) {
    root.classList.add("no-transitions");
  }
  root.classList.toggle("dark", nextDark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[p.theme]);
  root.dataset.text = p.text;
  root.dataset.font = p.font;
  root.lang = p.lang;
  if (themeChanged) {
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.remove("no-transitions"));
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== PREFS_KEY) return;
    current = read();
    apply(current);
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function snapshot(): Prefs {
  if (!loaded) {
    current = read();
    loaded = true;
  }
  return current;
}

export function setPrefs(patch: Partial<Prefs>) {
  current = { ...snapshot(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(current));
  } catch {
    // Private mode or full storage: the setting still applies for this visit.
  }
  apply(current);
  listeners.forEach((l) => l());
}

/** Forget saved settings (shared-device wipe) and return to the defaults. */
export function resetPrefs() {
  current = DEFAULT_PREFS;
  apply(current);
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_PREFS);
}
