"use client";

// The study session in progress, kept for this browser tab only: a reload, or a visit to the
// review queue and back, loses nothing typed. sessionStorage ends with the tab, so a shared
// device keeps no recall or notes text once it is closed.
import type { Channel, RepairAnswer, StudyPack } from "@/lib/api/types";

export interface DraftSession {
  step: 1 | 2 | 3 | 4;
  readTab: "samples" | "notes";
  /** A sample lesson by its id; a lesson built from notes in full, since rebuilding it needs the server. */
  lesson: { source: "bundled"; packId: string } | { source: "learner_notes"; pack: StudyPack } | null;
  /** The synthetic sample learner the session opened with. */
  sample: { id: string; name: string } | null;
  method: Extract<Channel, "keyboard" | "paper_photo" | "voice">;
  text: string;
  notesTitle: string;
  notesText: string;
  /** The title and notes the current lesson was built from, to notice later edits. */
  notesBuilt: string | null;
  jol: number | null;
  sessionId: string | null;
  savedId: string | null;
  /** Practice answers already checked, in order, so the results come back as they were. */
  repairs: RepairAnswer[];
}

export interface Draft extends DraftSession {
  savedAt: string;
  /** Practice answers typed in the results step and not checked yet, by idea. */
  answers: Record<string, string>;
  proofName: string;
}

const KEY = "marrow.draft";

let session: DraftSession | null = null;
let sessionHasWork = false;
let answers: Record<string, string> = {};
let proofName = "";

function store() {
  const typed = proofName.trim() !== "" || Object.values(answers).some((a) => a.trim() !== "");
  try {
    if (session && (sessionHasWork || typed)) {
      const draft: Draft = { ...session, answers, proofName, savedAt: new Date().toISOString() };
      sessionStorage.setItem(KEY, JSON.stringify(draft));
    } else {
      sessionStorage.removeItem(KEY);
    }
  } catch {
    // Storage full or blocked: the session still works, it just does not survive a reload.
  }
}

/** The studio reports its session after every change; `work` says it holds something typed. */
export function publishDraft(next: DraftSession, work: boolean) {
  session = next;
  sessionHasWork = work;
  store();
}

/** A new session starts with no typed answers, or with those of the draft it continues. */
export function beginDraft(from: Draft | null) {
  answers = from?.answers ?? {};
  proofName = from?.proofName ?? "";
}

export const draftAnswer = (conceptId: string) => answers[conceptId] ?? "";

export function saveDraftAnswer(conceptId: string, text: string) {
  answers = { ...answers, [conceptId]: text };
  store();
}

export const draftProofName = () => proofName;

export function saveDraftProofName(text: string) {
  proofName = text;
  store();
}

/** Start over, Start new, and erasing the device. */
export function clearDraft() {
  session = null;
  sessionHasWork = false;
  beginDraft(null);
  store();
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || isText(v);

function isLesson(v: unknown) {
  if (v === null) return true;
  if (!isRecord(v)) return false;
  if (v.source === "bundled") return isText(v.packId);
  const pack = v.pack;
  return (
    v.source === "learner_notes" &&
    isRecord(pack) &&
    isText(pack.id) &&
    isText(pack.title) &&
    isText(pack.source_text) &&
    Array.isArray(pack.concepts)
  );
}

// A draft written by an older version of Marrow, or damaged, is dropped instead of breaking the studio.
function isDraft(d: unknown): d is Draft {
  return (
    isRecord(d) &&
    [1, 2, 3, 4].includes(d.step as number) &&
    (d.readTab === "samples" || d.readTab === "notes") &&
    isLesson(d.lesson) &&
    (d.sample === null || (isRecord(d.sample) && isText(d.sample.id) && isText(d.sample.name))) &&
    ["keyboard", "paper_photo", "voice"].includes(d.method as string) &&
    isText(d.text) &&
    isText(d.notesTitle) &&
    isText(d.notesText) &&
    isTextOrNull(d.notesBuilt) &&
    (d.jol === null || (typeof d.jol === "number" && d.jol >= 0 && d.jol <= 100)) &&
    isTextOrNull(d.sessionId) &&
    isTextOrNull(d.savedId) &&
    Array.isArray(d.repairs) &&
    d.repairs.every((r) => isRecord(r) && isText(r.concept_id) && isText(r.answer_text)) &&
    isRecord(d.answers) &&
    Object.values(d.answers).every(isText) &&
    isText(d.proofName) &&
    isText(d.savedAt)
  );
}

export function readDraft(): Draft | null {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return isDraft(data) ? data : null;
  } catch {
    return null;
  }
}
