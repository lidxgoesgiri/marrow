import { CheckCircle2, XCircle } from "lucide-react";
import { plural } from "@/lib/labels";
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
  headingLevel?: "h2" | "h3";
  className?: string;
}) {
  const delta = meaning - rigid;
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2", className)}>
      <section data-status className="rounded-xl border border-penalty/30 bg-penalty-surface p-4">
        <H className="flex items-center gap-2 font-bold text-penalty">
          <XCircle aria-hidden className="size-5 shrink-0" />
          Strict spelling grader
        </H>
        <p className="tabular-nums mt-1 text-5xl font-extrabold">{rigid}%</p>
        <p className="mt-1 text-muted-foreground">
          {penalized === 0
            ? "No words marked wrong for spelling."
            : `${plural(penalized, "word")} marked wrong for spelling or language.`}
        </p>
      </section>
      <section data-status className="rounded-xl border border-rescued/30 bg-rescued-surface p-4">
        <H className="flex items-center gap-2 font-bold text-rescued">
          <CheckCircle2 aria-hidden className="size-5 shrink-0" />
          Marrow, reading for meaning
        </H>
        <p className="tabular-nums mt-1 text-5xl font-extrabold">
          {repaired ?? meaning}%
        </p>
        <p className="mt-1 text-muted-foreground">
          {repaired != null && repaired !== meaning
            ? `Up from ${meaning}% after fixing gaps.`
            : delta > 0
              ? `${delta} points fairer, same answer.`
              : "Same score: nothing was lost to spelling."}
        </p>
      </section>
    </div>
  );
}
