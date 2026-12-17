"use client";

// Learner data lives only in this browser's localStorage, split by a local profile name.
// No recall text is kept: only lesson titles, scores, and the review schedule.
import { useSyncExternalStore } from "react";
import type { SpacedReviewItem } from "@/lib/api/types";
import { clearDraft } from "@/lib/draft";
import { resetPrefs } from "@/lib/prefs";

export interface SavedReview extends SpacedReviewItem {
  done: boolean;
}
export interface SavedSession {
  id: string;
  savedAt: string;
  packId?: string;
  packTitle: string;
  /** Synthetic sample learner, shown in the learner's language when the list is read. */
  sampleName?: string;
  rigidScore: number;
  meaningScore: number;
  updatedScore: number | null;
  reviews: SavedReview[];
}
export interface DeviceData {
  profile: string;
  profiles: Record<string, SavedSession[]>;
}

const KEY = "marrow.device";
export const GUEST = "Guest learner";
const EMPTY: DeviceData = { profile: GUEST, profiles: {} };

let cache: DeviceData | null = null;
const listeners = new Set<() => void>();

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function isReview(r: unknown): r is SavedReview {
  return (
    isRecord(r) &&
    typeof r.concept_id === "string" &&
    typeof r.label === "string" &&
    typeof r.prompt === "string" &&
    typeof r.interval_days === "number" &&
    typeof r.due_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.due_date) &&
    typeof r.done === "boolean"
  );
}

function isSession(s: unknown): s is SavedSession {
  return (
    isRecord(s) &&
    typeof s.id === "string" &&
    typeof s.savedAt === "string" &&
    !Number.isNaN(Date.parse(s.savedAt)) &&
    typeof s.packTitle === "string" &&
    typeof s.rigidScore === "number" &&
    typeof s.meaningScore === "number" &&
    Array.isArray(s.reviews) &&
    s.reviews.every(isReview)
  );
}

// The stored data is checked entry by entry: one damaged session is dropped instead of
// breaking every page or taking the intact ones with it.
function read(): DeviceData {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!isRecord(data) || !isRecord(data.profiles)) return EMPTY;
    const profiles: DeviceData["profiles"] = Object.fromEntries(
      Object.entries(data.profiles).flatMap(([name, list]) =>
        Array.isArray(list) ? [[name, list.filter(isSession)]] : [],
      ),
    );
    return { profile: typeof data.profile === "string" ? data.profile : GUEST, profiles };
  } catch {
    return EMPTY;
  }
}

function write(data: DeviceData) {
  cache = data;
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked: keep working for this visit only.
  }
  listeners.forEach((l) => l());
}

function snapshot(): DeviceData {
  cache ??= read();
  return cache;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== KEY) return;
    cache = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDevice(): DeviceData {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

export function activeSessions(data: DeviceData): SavedSession[] {
  return data.profiles[data.profile] ?? [];
}

export function saveSession(session: SavedSession) {
  const data = snapshot();
  const others = activeSessions(data).filter((s) => s.id !== session.id);
  write({ ...data, profiles: { ...data.profiles, [data.profile]: [session, ...others] } });
}

export function removeSession(id: string) {
  const data = snapshot();
  const kept = activeSessions(data).filter((s) => s.id !== id);
  write({ ...data, profiles: { ...data.profiles, [data.profile]: kept } });
}

export function setReviewDone(sessionId: string, review: SavedReview, done: boolean) {
  const data = snapshot();
  const sessions = activeSessions(data).map((s) =>
    s.id !== sessionId
      ? s
      : {
          ...s,
          reviews: s.reviews.map((r) =>
            r.concept_id === review.concept_id && r.interval_days === review.interval_days
              ? { ...r, done }
              : r,
          ),
        },
  );
  write({ ...data, profiles: { ...data.profiles, [data.profile]: sessions } });
}

export function switchProfile(name: string) {
  const profile = name.trim().slice(0, 40) || GUEST;
  const data = snapshot();
  write({ profile, profiles: { [profile]: [], ...data.profiles } });
}

export function countSessions(data: DeviceData): number {
  return Object.values(data.profiles).reduce((n, list) => n + list.length, 0);
}

export function dueReviews(data: DeviceData, today: string) {
  return activeSessions(data).flatMap((s) =>
    s.reviews.filter((r) => !r.done && r.due_date <= today).map((r) => ({ session: s, review: r })),
  );
}

/** Erase every Marrow key in this browser: sessions, profiles, reading settings, and this tab's draft. */
export function wipeDevice() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("marrow."))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // Nothing stored or storage blocked: nothing to erase.
  }
  cache = EMPTY;
  listeners.forEach((l) => l());
  clearDraft();
  resetPrefs();
}

/** The learner's local calendar day as YYYY-MM-DD (review dates count from it). */
export function todayIso(date = new Date()): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}
