import type { Channel, StudyPack } from "@/lib/api/types";

export interface Lesson {
  pack: StudyPack;
  source: "bundled" | "learner_notes";
}

export type Method = Extract<Channel, "keyboard" | "paper_photo" | "voice">;
