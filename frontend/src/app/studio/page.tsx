import type { Metadata } from "next";
import { Suspense } from "react";
import { Studio } from "@/components/studio/studio";

export const metadata: Metadata = {
  title: "Study session",
  description: "Read a lesson, recall it your way, and see what you understood.",
};

export default function StudioPage() {
  return (
    <Suspense fallback={<div aria-busy="true" className="min-h-screen" />}>
      <Studio />
    </Suspense>
  );
}
