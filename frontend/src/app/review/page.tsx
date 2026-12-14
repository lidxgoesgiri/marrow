import type { Metadata } from "next";
import { ReviewQueue } from "@/components/review-queue";

export const metadata: Metadata = {
  title: "Review queue",
  description: "Ideas to practice again 3 and 7 days after a study session, saved only on this device.",
};

export default function ReviewPage() {
  return <ReviewQueue />;
}
