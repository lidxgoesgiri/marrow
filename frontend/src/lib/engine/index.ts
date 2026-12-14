// Offline grading engine: a TypeScript mirror of the backend that gives identical numbers and
// sentences, so the app keeps working without the API. Only `audit_id` is random.

import type { StudyPack, SyntheticPersona } from "@/lib/api/types";
import biology from "@/lib/demo/data/packs/biology_respiration.json";
import civics from "@/lib/demo/data/packs/civics_checks_balances.json";
import physics from "@/lib/demo/data/packs/physics_ohms_law.json";
import personaData from "@/lib/demo/data/personas.json";

export { RULES_VERSION, auditRecall } from "./audit";
export { applyRepairs, spacedReviews } from "./repair";
export { extractStudyPack } from "./extract";
export { buildProofHtml, buildReviewIcs } from "./exports";

// Same order as the backend catalog (sorted file names).
const PACKS = [biology, civics, physics] as StudyPack[];
// The backend model defaults is_synthetic to true; the JSON leaves it out.
const PERSONAS = (personaData as unknown as SyntheticPersona[]).map((p) => ({
  ...p,
  is_synthetic: true,
}));

export const bundledPacks = (): StudyPack[] => PACKS;
export const findPack = (id: string): StudyPack | undefined => PACKS.find((p) => p.id === id);
export const personas = (): SyntheticPersona[] => PERSONAS;
