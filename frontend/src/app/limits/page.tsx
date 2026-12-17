import { LimitsView } from "@/components/limits-view";
import { routeMetadata } from "../route-metadata";

export const metadata = routeMetadata(
  "/limits",
  "Accessibility & limits · Marrow",
  "How Marrow works with a keyboard, without color alone, on slow internet and shared devices, the checks behind each answer, and what it cannot do yet.",
);

export default function LimitsPage() {
  return <LimitsView />;
}
