"use client";

// One entry point for grading, repair, and exports. Grading runs on this device at once;
// the server signs the same result in the background. The device engine applies the same
// rules and gives the same numbers, so nothing waits for the network.
import { api, ApiProblem, ApiUnreachable, decodeEnvelope } from "@/lib/api/client";
import type {
  Channel,
  RecallSource,
  RepairAnswer,
  RepairOutcome,
  SealedAudit,
  SemanticAuditReport,
  SignedAuditEnvelope,
  SpacedReviewItem,
  StudyPack,
} from "@/lib/api/types";
import { isOffline, setServerState } from "@/lib/connection";
import * as engine from "@/lib/engine";

// The server's upload limit and wording (backend/app/study/handler.py and ingest.py).
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const NOT_TEXT = "Upload a PDF or a .txt file, or paste your notes.";

export type GradeSource = "server" | "device";

export interface Graded {
  sealed: SealedAudit;
  /** Signed copy from the server; null when graded on this device. */
  envelope: SignedAuditEnvelope | null;
  source: GradeSource;
}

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
      // A slow or failing server is not "offline": only a failed network flips the badge.
      if (err.offline) setServerState("unreachable");
      return null;
    }
    if (err instanceof ApiProblem && err.status === 401) return null;
    throw err;
  }
}

/** Everything the learner is told: scores, flags, and each idea's status and conflict. */
const verdict = (r: SemanticAuditReport) =>
  JSON.stringify([
    r.rules_version,
    r.meaning_score,
    r.rigid_baseline.score,
    r.anti_gaming_flags,
    r.concept_results.map((c) => [c.concept_id, c.status, c.conflict]),
  ]);

export interface GradeInput {
  pack: StudyPack;
  lessonSource: SealedAudit["lesson_source"];
  recallText: string;
  channel: Channel;
  jol: number;
}

/**
 * Grade on this device right away. `signed` resolves later with the server's signed copy,
 * or null when the server is away or disagrees (an older rules version): keep the device result.
 */
export function gradeRecall(input: GradeInput): { graded: Graded; signed: Promise<Graded | null> } {
  const report = engine.auditRecall(input.pack, input.recallText, input.channel, input.jol);
  const graded: Graded = {
    sealed: {
      pack: input.pack,
      lesson_source: input.lessonSource,
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    },
    envelope: null,
    source: "device",
  };
  const signed = tryServer(() =>
    api.audit({
      study_pack_id: input.lessonSource === "bundled" ? input.pack.id : null,
      custom_study_pack: input.lessonSource === "learner_notes" ? input.pack : null,
      recall_text: input.recallText,
      channel: input.channel,
      jol_confidence: input.jol,
    }),
  )
    .then((res): Graded | null => {
      if (!res) return null;
      const sealed = decodeEnvelope<SealedAudit>(res.envelope);
      return verdict(sealed.report) === verdict(report) ? { sealed, envelope: res.envelope, source: "server" } : null;
    })
    .catch((err: unknown) => {
      // tryServer already turned a lost or slow network into null: anything else is a bug.
      console.error(err);
      return null;
    });
  return { graded, signed };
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

export async function proofHtml(
  graded: Graded,
  alias: string | null,
  today: string,
  recallSource?: RecallSource,
): Promise<string> {
  const envelope = graded.envelope;
  const html = envelope ? await tryServer(() => api.proofHtml(envelope, alias, today, recallSource)) : null;
  return html ?? engine.buildProofHtml(graded.sealed, alias, today, recallSource);
}

export async function reviewIcs(graded: Graded, today: string): Promise<string> {
  const envelope = graded.envelope;
  const ics = envelope ? await tryServer(() => api.spacedIcs(envelope, today)) : null;
  return ics ?? engine.buildReviewIcs(graded.sealed, today, new Date());
}

/** Turn pasted notes or a file into a lesson. PDFs need the server; text works offline. */
export async function buildLesson(fields: {
  title: string;
  subject?: string;
  rawText?: string;
  file?: File;
}): Promise<{ pack: StudyPack; warnings: string[] }> {
  const res = await tryServer(() => api.extract(fields));
  if (res) return { pack: res.study_pack, warnings: res.warnings };
  let text = fields.rawText ?? "";
  if (fields.file) {
    // The server's checks, in its order: size, then a PDF by its first bytes, then strict UTF-8.
    if (fields.file.size > MAX_UPLOAD_BYTES) {
      throw new ApiProblem(413, "payload_too_large", "This file is larger than 4 MB. Paste the key pages as text.");
    }
    const bytes = new Uint8Array(await fields.file.arrayBuffer());
    if (String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") {
      // Online, the server was only slow or failing: say that, not that the learner is offline.
      throw isOffline()
        ? new ApiProblem(
            422,
            "pdf_needs_connection",
            "Reading a PDF needs a connection. Paste the text instead, or pick a sample lesson.",
          )
        : new ApiProblem(503, "pdf_server_busy", "The server did not answer in time. Try again, or paste the text.");
    }
    try {
      // Keeps a byte order mark, as Python's bytes.decode("utf-8") does.
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new ApiProblem(415, "unsupported_media_type", NOT_TEXT);
    }
    if (text.includes("\0")) throw new ApiProblem(415, "unsupported_media_type", NOT_TEXT);
  }
  return engine.extractStudyPack(fields.title, text, fields.subject);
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
