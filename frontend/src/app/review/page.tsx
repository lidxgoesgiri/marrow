import { ReviewQueue } from "@/components/review-queue";
import { routeMetadata } from "../route-metadata";

export const metadata = routeMetadata(
  "/review",
  "Review queue · Marrow",
  "Ideas to practice again 3 and 7 days after a study session, saved only on this device.",
);

export default function ReviewPage() {
  return <ReviewQueue />;
}
