// Types generated from api/openapi.yaml (`pnpm gen:api`). The offline engine and the UI
// both use these, so a backend model change shows up here as a type error.
import type { components } from "./schema";

type Schemas = components["schemas"];

export type StudyPack = Schemas["StudyPack"];
export type ConceptNode = Schemas["ConceptNode"];
export type KeyTerm = Schemas["KeyTerm"];
export type MicroCheck = Schemas["MicroCheck"];
export type CausalLink = Schemas["CausalLink"];
export type AuditRequest = Schemas["AuditRequest"];
export type AuditResponse = Schemas["AuditResponse"];
export type SemanticAuditReport = Schemas["SemanticAuditReport"];
export type RescuedToken = Schemas["RescuedToken"];
export type RigidBaselineResult = Schemas["RigidBaselineResult"];
export type ConceptAuditItem = Schemas["ConceptAuditItem"];
export type CalibrationInsight = Schemas["CalibrationInsight"];
export type SignedAuditEnvelope = Schemas["SignedAuditEnvelope"];
export type RecallSource = NonNullable<Schemas["ProofRequest"]["recall_source"]>;
export type RepairAnswer = Schemas["RepairAnswer"];
export type RepairOutcome = Schemas["RepairOutcome"];
export type RepairRequest = Schemas["RepairRequest"];
export type RepairResponse = Schemas["RepairResponse"];
export type SpacedReviewItem = Schemas["SpacedReviewItem"];
export type OcrResult = Schemas["OcrResult"];
export type DemoBundle = Schemas["DemoBundle"];
export type SyntheticPersona = Schemas["SyntheticPersona"];
export type ExtractResponse = Schemas["ExtractResponse"];
export type Health = Schemas["Health"];

export type Channel = AuditRequest["channel"];
export type ConceptStatus = ConceptAuditItem["status"];
export type RescueReason = RescuedToken["rescue_reason"];
export type AntiGamingFlag = SemanticAuditReport["anti_gaming_flags"][number];

/** Mirrors backend `RepairState` inside the signed envelope payload. */
export interface RepairState {
  covered: Record<string, string[]>;
  updated_score: number | null;
  score_gain: number;
  repaired_ids: string[];
  /** Ideas whose key terms were only listed at first and were explained in practice. */
  explained?: string[];
}

/** Mirrors backend `SealedAudit`: what repair and exports need, held by the browser. */
export interface SealedAudit {
  pack: StudyPack;
  lesson_source: "bundled" | "learner_notes";
  report: SemanticAuditReport;
  repair: RepairState;
}
