import type { Channel, StudyPack } from "@/lib/api/types";

export interface Lesson {
  pack: StudyPack;
  source: "bundled" | "learner_notes";
}

export type Method = Extract<Channel, "keyboard" | "paper_photo" | "voice">;

/** Where the lesson comes from in the Read step. */
export type ReadTab = "samples" | "notes";

export interface Notes {
  title: string;
  text: string;
}
