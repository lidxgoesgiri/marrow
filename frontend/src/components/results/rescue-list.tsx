import { ArrowRight } from "lucide-react";
import type { RescuedToken } from "@/lib/api/types";
import { REASON } from "@/lib/labels";

/** Every word Marrow read generously, with the rule that allowed it. */
export function RescueList({ tokens }: { tokens: RescuedToken[] }) {
  if (tokens.length === 0) {
    return <p className="text-muted-foreground">No words needed rescuing: every key term matched exactly.</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {tokens.map((t) => (
        <li
          key={`${t.concept_id}-${t.learner_token}-${t.matched_term}`}
          className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border bg-card px-3 py-1.5"
        >
          <span className="font-bold">{t.learner_token}</span>
          <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
          <span className="sr-only">read as</span>
          <span className="font-bold text-rescued">{t.matched_term}</span>
          <span className="text-sm text-muted-foreground">{REASON[t.rescue_reason]}</span>
        </li>
      ))}
    </ul>
  );
}
