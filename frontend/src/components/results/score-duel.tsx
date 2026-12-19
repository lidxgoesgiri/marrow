"use client";

import { CheckCircle2, CircleEqual, XCircle } from "lucide-react";
import { motion } from "motion/react";
import { AnimatedNumber } from "@/components/motion-primitives";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// The mark follows the numbers, not the card: red only where the strict check cost points,
// green only where Marrow gave more, and the same plain look on both when they agree.
const TONE = {
  penalty: { Icon: XCircle, box: "border-penalty/30 bg-penalty-surface", text: "text-penalty", track: "bg-penalty/15", bar: "bg-penalty" },
  rescued: { Icon: CheckCircle2, box: "border-rescued/30 bg-rescued-surface", text: "text-rescued", track: "bg-rescued/15", bar: "bg-rescued" },
  same: {
    Icon: CircleEqual,
    box: "border-border-strong/40 bg-secondary",
    text: "text-foreground",
    track: "bg-muted-foreground/15",
    bar: "bg-muted-foreground",
  },
};

/** The before/after pair: a strict spelling grader next to Marrow's spelling-tolerant one. */
export function ScoreDuel({
  rigid,
  meaning,
  penalized,
  repaired,
  flagged = false,
  headingLevel = "h3",
  className,
}: {
  rigid: number;
  meaning: number;
  penalized: number;
  repaired?: number | null;
  /** A check such as copying the lesson stopped the grading; a note below says why. */
  flagged?: boolean;
  headingLevel?: "h2" | "h3" | "h4";
  className?: string;
}) {
  const { t } = useT();
  const delta = meaning - rigid;
  const shownMeaning = repaired ?? meaning;

  // Each card is a subgrid of the same four rows, so the titles share one height and the numbers line up.
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
      <ScoreCard
        heading={headingLevel}
        tone={rigid < meaning ? "penalty" : "same"}
        title={t.scoreDuel.rigidTitle}
        score={rigid}
        note={
          flagged && rigid === 0
            ? t.scoreDuel.notScored
            : penalized > 0
              ? t.scoreDuel.penalized(penalized)
              : rigid === 0
                ? t.studio.results.duelNoKeyTerms
                : t.scoreDuel.noPenalty
        }
      />
      <ScoreCard
        heading={headingLevel}
        tone={shownMeaning > rigid ? "rescued" : "same"}
        title={t.scoreDuel.marrowTitle}
        score={shownMeaning}
        note={
          flagged && shownMeaning === 0
            ? t.scoreDuel.notScored
            : repaired != null && repaired !== meaning
              ? t.scoreDuel.repairedFrom(meaning)
              : delta > 0
                ? t.scoreDuel.fairer(delta)
                : meaning === 0
                  ? t.studio.results.duelBothEmpty
                  : t.scoreDuel.sameScore
        }
      />
      <p className="text-sm text-muted-foreground sm:col-span-2">{t.scoreDuel.keyTermsNote}</p>
    </div>
  );
}

function ScoreCard({
  heading: H,
  tone,
  title,
  score,
  note,
}: {
  heading: "h2" | "h3" | "h4";
  tone: keyof typeof TONE;
  title: string;
  score: number;
  note: string;
}) {
  const { Icon, box, text, track, bar } = TONE[tone];
  return (
    <section data-status className={cn("row-span-4 grid grid-rows-subgrid gap-y-0 rounded-xl border p-4", box)}>
      <H className={cn("flex items-start gap-2 leading-snug font-bold", text)}>
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>{title}</span>
      </H>
      <p className="tabular-nums mt-1 text-5xl font-extrabold">
        <AnimatedNumber value={score} />%
      </p>
      <div aria-hidden="true" className={cn("mt-3 h-2 w-full overflow-hidden rounded-full", track)}>
        <motion.div
          initial={false}
          animate={{ scaleX: Math.max(0.02, Math.min(1, score / 100)) }}
          transition={{ duration: 0.4, ease: [0.2, 0, 0, 1] }}
          className={cn("h-full origin-left rounded-full", bar)}
        />
      </div>
      <p className="mt-2.5 text-muted-foreground">{note}</p>
    </section>
  );
}
