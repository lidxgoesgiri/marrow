import type { Metadata } from "next";
import { Suspense } from "react";
import { Studio } from "@/components/studio/studio";
import { routeMetadata } from "../route-metadata";

export const metadata: Metadata = routeMetadata(
  "/studio",
  "Study session · Marrow",
  "Read a short lesson, recall it by typing, speaking, or a paper photo, and see which key ideas Marrow found in your words.",
);

export default function StudioPage() {
  return (
    // Taller than the scroll to a sample's results, so the footer never counts as shifting into view.
    <Suspense fallback={<div aria-busy="true" className="min-h-[300vh]" />}>
      <Studio />
    </Suspense>
  );
}
