// Plain-language labels shared by the UI. Wording matches the backend's proof export.
import type { AntiGamingFlag, Channel, ConceptStatus, RescueReason } from "@/lib/api/types";

export const REASON: Record<RescueReason, string> = {
  ocr_noise_fix: "Handwriting scan fix",
  bilingual_codeswitch: "Indonesian or Spanish word",
  phonetic_match: "Spelled by sound",
  edit_distance: "Small typo",
};

export const STATUS: Record<ConceptStatus, string> = {
  mastered: "Mastered",
  partial: "Partly explained",
  blind_spot: "Blind spot",
};

export const BAND = {
  well_calibrated: "Well calibrated",
  overconfident: "More confident than the recall showed",
  underconfident: "Less confident than the recall showed",
} as const;

export const FLAG_ADVICE: Record<AntiGamingFlag, string> = {
  too_short_to_verify:
    "Your recall is too short to check. Write at least one full sentence about what you remember.",
  copied_from_lesson:
    "Your recall matches the lesson text word for word. Close the notes and use your own words.",
  keyword_list_without_explanation:
    "You listed key words. Explain how they connect to earn full credit.",
};

export const CHANNEL: Record<Channel, string> = {
  keyboard: "Typed",
  paper_photo: "Photo of a handwritten note",
  voice: "Spoken",
  synthetic_sample: "Sample text",
};

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** YYYY-MM-DD as a local, readable day using the viewer's locale. */
export function formatDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(
    new Date(y, m - 1, d),
  );
}
