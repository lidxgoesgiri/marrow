import type { Metadata } from "next";
import { LimitsView } from "@/components/limits-view";

export const metadata: Metadata = {
  title: "Accessibility & limits",
  description: "How Marrow answers the AccessED accessibility questions, with evidence, and what it cannot do yet.",
};

export default function LimitsPage() {
  return <LimitsView />;
}
