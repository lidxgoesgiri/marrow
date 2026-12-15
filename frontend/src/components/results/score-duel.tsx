"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { motion } from "motion/react";
import { AnimatedNumber } from "@/components/motion-primitives";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The before/after pair: a strict spelling grader next to Marrow's reading for meaning. */
export function ScoreDuel({
  rigid,
  meaning,
  penalized,
  repaired,
  headingLevel: H = "h3",
  className,
}: {
  rigid: number;
  meaning: number;
  penalized: number;
  repaired?: number | null;
  headingLevel?: "h2" | "h3" | "h4";
  className?: string;
}) {
  const { t } = useT();
  const delta = meaning - rigid;
  const shownMeaning = repaired ?? meaning;

  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
      <section
        data-status
        className="grid grid-rows-[minmax(3rem,auto)_auto_auto_1fr] rounded-xl border border-penalty/30 bg-penalty-surface p-4"
      >
        <H className="flex items-start gap-2 leading-snug font-bold text-penalty">
          <XCircle aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>{t.scoreDuel.rigidTitle}</span>
        </H>
        <p className="tabular-nums mt-1 text-5xl font-extrabold">
          <AnimatedNumber value={rigid} />%
        </p>
        <div
          aria-hidden="true"
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-penalty/15"
        >
          <motion.div
            initial={false}
            animate={{ scaleX: Math.max(0.02, Math.min(1, rigid / 100)) }}
            transition={{ duration: 0.4, ease: [0.2, 0, 0, 1] }}
            className="h-full origin-left rounded-full bg-penalty"
          />
        </div>
        <p className="mt-2.5 text-muted-foreground">
          {penalized === 0 ? t.scoreDuel.noPenalty : t.scoreDuel.penalized(penalized)}
        </p>
      </section>
      <section
        data-status
        className="grid grid-rows-[minmax(3rem,auto)_auto_auto_1fr] rounded-xl border border-rescued/30 bg-rescued-surface p-4"
      >
        <H className="flex items-start gap-2 leading-snug font-bold text-rescued">
          <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>{t.scoreDuel.marrowTitle}</span>
        </H>
        <p className="tabular-nums mt-1 text-5xl font-extrabold">
          <AnimatedNumber value={shownMeaning} />%
        </p>
        <div
          aria-hidden="true"
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-rescued/15"
        >
          <motion.div
            initial={false}
            animate={{ scaleX: Math.max(0.02, Math.min(1, shownMeaning / 100)) }}
            transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}
            className="h-full origin-left rounded-full bg-rescued"
          />
        </div>
        <p className="mt-2.5 text-muted-foreground">
          {repaired != null && repaired !== meaning
            ? t.scoreDuel.repairedFrom(meaning)
            : delta > 0
              ? t.scoreDuel.fairer(delta)
              : t.scoreDuel.sameScore}
        </p>
      </section>
    </div>
  );
}
