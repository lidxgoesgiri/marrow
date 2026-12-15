"use client";

import { ArrowRight } from "lucide-react";
import type { RescuedToken } from "@/lib/api/types";
import { useT } from "@/lib/i18n";

/** Every word Marrow read generously, with the rule that allowed it. */
export function RescueList({
  tokens,
  matchedExactCount,
}: {
  tokens: RescuedToken[];
  matchedExactCount?: number;
}) {
  const { t } = useT();
  if (tokens.length === 0) {
    if (matchedExactCount === 0) {
      return <p className="text-muted-foreground">{t.rescue.noneFound}</p>;
    }
    return <p className="text-muted-foreground">{t.rescue.allExact}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {tokens.map((tok) => (
        <li
          key={`${tok.concept_id}-${tok.learner_token}-${tok.matched_term}`}
          className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border bg-card px-3 py-1.5"
        >
          <span className="font-bold">{tok.learner_token}</span>
          <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
          <span className="sr-only">{t.rescue.readAsSr}</span>
          <span className="font-bold text-rescued">{tok.matched_term}</span>
          <span className="text-sm text-muted-foreground">{t.labels.reason[tok.rescue_reason]}</span>
        </li>
      ))}
    </ul>
  );
}
