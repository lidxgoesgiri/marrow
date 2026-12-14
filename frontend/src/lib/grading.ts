"use client";

// One entry point for grading, repair, and exports. Each call tries the API first and
// falls back to the on-device engine, which applies the same rules and gives the same numbers.
import { api, ApiProblem, ApiUnreachable, decodeEnvelope } from "@/lib/api/client";
import type {
  Channel,
  RepairAnswer,
  RepairOutcome,
  SealedAudit,
  SignedAuditEnvelope,
  SpacedReviewItem,
  StudyPack,
} from "@/lib/api/types";
import { setServerState } from "@/lib/connection";
import * as engine from "@/lib/engine";

export type GradeSource = "server" | "device";

export interface Graded {
  sealed: SealedAudit;
  /** Signed copy from the server; null when graded on this device. */
  envelope: SignedAuditEnvelope | null;
  source: GradeSource;
}

export const OFFLINE_NOTICE =
  "Unable to reach the server. Marrow switched to offline mode so you can keep studying.";

/** null means "use the device": offline, timeout, server error, or an expired signed result. */
async function tryServer<T>(call: () => Promise<T>): Promise<T | null> {
  if (!navigator.onLine) {
    setServerState("unreachable");
    return null;
  }
  try {
    const result = await call();
    setServerState("reachable");
    return result;
  } catch (err) {
    if (err instanceof ApiUnreachable) {
      setServerState("unreachable");
      return null;
    }
    if (err instanceof ApiProblem && err.status === 401) return null;
    throw err;
  }
}

export async function gradeRecall(input: {
  pack: StudyPack;
  lessonSource: SealedAudit["lesson_source"];
  recallText: string;
  channel: Channel;
  jol: number;
}): Promise<Graded> {
  const res = await tryServer(() =>
    api.audit({
      study_pack_id: input.lessonSource === "bundled" ? input.pack.id : null,
      custom_study_pack: input.lessonSource === "learner_notes" ? input.pack : null,
      recall_text: input.recallText,
      channel: input.channel,
      jol_confidence: input.jol,
    }),
  );
  if (res) {
    return { sealed: decodeEnvelope<SealedAudit>(res.envelope), envelope: res.envelope, source: "server" };
  }
  const report = engine.auditRecall(input.pack, input.recallText, input.channel, input.jol);
  return {
    sealed: {
      pack: input.pack,
      lesson_source: input.lessonSource,
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    },
    envelope: null,
    source: "device",
  };
}

export interface Repaired {
  graded: Graded;
  outcomes: RepairOutcome[];
  reviews: SpacedReviewItem[];
}

export async function repairConcepts(
  graded: Graded,
  answers: RepairAnswer[],
  today: string,
): Promise<Repaired> {
  const envelope = graded.envelope;
  const res = envelope
    ? await tryServer(() => api.repair({ envelope, responses: answers, base_date_iso: today }))
    : null;
  if (res) {
    return {
      graded: { sealed: decodeEnvelope<SealedAudit>(res.envelope), envelope: res.envelope, source: "server" },
      outcomes: res.concept_outcomes,
      reviews: res.spaced_reviews,
    };
  }
  const { sealed, outcomes } = engine.applyRepairs(graded.sealed, answers);
  return {
    graded: { sealed, envelope: null, source: "device" },
    outcomes,
    reviews: engine.spacedReviews(sealed, today),
  };
}

export function reviewSchedule(graded: Graded, today: string): SpacedReviewItem[] {
  return engine.spacedReviews(graded.sealed, today);
}

export async function proofHtml(graded: Graded, alias: string | null): Promise<string> {
  const envelope = graded.envelope;
  const html = envelope ? await tryServer(() => api.proofHtml(envelope, alias)) : null;
  return html ?? engine.buildProofHtml(graded.sealed, alias, new Date());
}

export async function reviewIcs(graded: Graded, today: string): Promise<string> {
  const envelope = graded.envelope;
  const ics = envelope ? await tryServer(() => api.spacedIcs(envelope, today)) : null;
  return ics ?? engine.buildReviewIcs(graded.sealed, today, new Date());
}

/** Turn pasted notes or a file into a lesson. PDFs need the server; text works offline. */
export async function buildLesson(fields: {
  title: string;
  rawText?: string;
  file?: File;
}): Promise<{ pack: StudyPack; warnings: string[] }> {
  const res = await tryServer(() => api.extract(fields));
  if (res) return { pack: res.study_pack, warnings: res.warnings };
  let text = fields.rawText ?? "";
  if (fields.file) {
    const isText = fields.file.type === "text/plain" || fields.file.name.toLowerCase().endsWith(".txt");
    if (!isText) {
      throw new Error("Reading a PDF needs a connection. Paste the text instead, or pick a sample lesson.");
    }
    text = await fields.file.text();
  }
  return engine.extractStudyPack(fields.title, text);
}

export function saveFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
