"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  CircleDashed,
  FileDown,
  Gauge,
  LoaderCircle,
  PencilLine,
  ShieldAlert,
} from "lucide-react";
import { AnnotatedText } from "@/components/results/annotated-text";
import { RescueList } from "@/components/results/rescue-list";
import { ScoreDuel } from "@/components/results/score-duel";
import { SpeakButton } from "@/components/speak-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type {
  ConceptAuditItem,
  ConceptNode,
  ConceptStatus,
  RepairOutcome,
  SpacedReviewItem,
} from "@/lib/api/types";
import { proofHtml, reviewIcs, saveFile, type Graded } from "@/lib/grading";
import { BAND, FLAG_ADVICE, STATUS, formatDay, plural } from "@/lib/labels";
import { todayIso } from "@/lib/store";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<ConceptStatus, { icon: typeof CheckCircle2; box: string; text: string }> = {
  mastered: { icon: CheckCircle2, box: "border-rescued/30 bg-rescued-surface", text: "text-rescued" },
  partial: { icon: CircleDashed, box: "border-border-strong/40 bg-secondary", text: "text-foreground" },
  blind_spot: { icon: AlertTriangle, box: "border-blindspot/30 bg-blindspot-surface", text: "text-blindspot" },
};

export function StepResults({
  graded,
  recallText,
  outcomes,
  reviews,
  notice,
  profile,
  saved,
  onRepair,
  onEditRecall,
  onRemoveSaved,
}: {
  graded: Graded;
  recallText: string;
  outcomes: Record<string, RepairOutcome>;
  reviews: SpacedReviewItem[];
  notice: string | null;
  profile: string;
  saved: boolean;
  onRepair: (conceptId: string, answer: string) => Promise<string | null>;
  onEditRecall: () => void;
  onRemoveSaved: () => void;
}) {
  const { report, pack, repair } = graded.sealed;
  const cal = report.calibration;
  const flags = report.anti_gaming_flags;
  const concepts = new Map(pack.concepts.map((c) => [c.id, c]));

  return (
    <div className="grid gap-10">
      {notice && (
        <p className="flex max-w-[65ch] items-start gap-3 rounded-lg border border-blindspot/30 bg-blindspot-surface p-4">
          <ShieldAlert aria-hidden className="mt-1 size-5 shrink-0 text-blindspot" />
          {notice}
        </p>
      )}

      <section aria-labelledby="res-scores" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 id="res-scores" className="text-2xl font-bold">
            Two grades for the same answer
          </h3>
          <SpeakButton id="feedback" text={report.tts_summary} label="Read feedback aloud" />
        </div>
        <ScoreDuel
          rigid={report.rigid_baseline.score}
          meaning={report.meaning_score}
          penalized={report.rigid_baseline.penalized_tokens.length}
          repaired={repair.updated_score}
          headingLevel="h3"
        />
        <p role="status" className="sr-only">
          {repair.updated_score != null ? `Mastery is now ${repair.updated_score}%.` : ""}
        </p>
        <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
          <Gauge aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
          <div>
            <p className="font-bold">
              You felt {cal.jol_confidence}% sure. Marrow scored {cal.meaning_score}%. {BAND[cal.band]}.
            </p>
            <p className="mt-1 text-muted-foreground">{cal.plain_advice}</p>
          </div>
        </div>
        {flags.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-blindspot/30 bg-blindspot-surface p-4">
            <AlertTriangle aria-hidden className="mt-1 size-5 shrink-0 text-blindspot" />
            <div className="grid gap-1">
              {flags.map((f) => (
                <p key={f}>{FLAG_ADVICE[f]}</p>
              ))}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="res-read" className="grid gap-4">
        <h3 id="res-read" className="text-2xl font-bold">
          What Marrow read
        </h3>
        <AnnotatedText
          text={recallText}
          rescued={report.rescued_tokens.map((t) => t.learner_token)}
          className="ruled max-w-[65ch] rounded-lg border bg-card px-4 py-3 text-lg"
        />
        <p className="text-muted-foreground">
          {report.rescued_tokens.length === 0
            ? "Every key term matched the answer key exactly."
            : `Underlined: ${plural(report.rescued_tokens.length, "word")} a strict grader would mark wrong but Marrow read for meaning.`}
        </p>
        <RescueList tokens={report.rescued_tokens} />
        <Button variant="outline" className="w-fit" onClick={onEditRecall}>
          <PencilLine aria-hidden />
          Edit recall and check again
        </Button>
      </section>

      <section aria-labelledby="res-ideas" className="grid gap-4">
        <h3 id="res-ideas" className="text-2xl font-bold">
          Idea by idea
        </h3>
        <ul className="grid gap-4">
          {report.concept_results.map((item) => (
            <ConceptCard
              key={item.concept_id}
              item={item}
              concept={concepts.get(item.concept_id)}
              outcome={outcomes[item.concept_id]}
              onRepair={(answer) => onRepair(item.concept_id, answer)}
            />
          ))}
        </ul>
      </section>

      <Exports graded={graded} reviews={reviews} profile={profile} saved={saved} onRemoveSaved={onRemoveSaved} />
    </div>
  );
}

function ConceptCard({
  item,
  concept,
  outcome,
  onRepair,
}: {
  item: ConceptAuditItem;
  concept: ConceptNode | undefined;
  outcome: RepairOutcome | undefined;
  onRepair: (answer: string) => Promise<string | null>;
}) {
  const id = useId();
  const status = outcome?.status_after ?? item.status;
  const style = STATUS_STYLE[status];
  const Icon = style.icon;
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsRepair = item.status !== "mastered" && !outcome?.repaired;

  async function submit() {
    if ((answer.match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0) < 2) {
      setError("Answer in a short sentence of your own.");
      return;
    }
    setBusy(true);
    setError(await onRepair(answer));
    setBusy(false);
  }

  return (
    <li data-status className={cn("grid gap-3 rounded-xl border p-5", style.box)}>
      <p className={cn("flex items-center gap-2 font-bold", style.text)}>
        <Icon aria-hidden className="size-5 shrink-0" />
        {STATUS[status]}
        {outcome?.repaired && <span className="font-normal text-muted-foreground">· fixed just now</span>}
      </p>
      <h4 className="text-xl font-bold">{item.label}</h4>
      {item.evidence_quote && (
        <figure className="grid gap-1">
          <figcaption className="text-sm font-bold text-muted-foreground">In your words</figcaption>
          <blockquote className="border-l-4 border-primary pl-3">{item.evidence_quote}</blockquote>
        </figure>
      )}
      {!outcome?.repaired && <p>{item.plain_feedback}</p>}

      {outcome && <p className="font-bold">{outcome.feedback}</p>}
      {outcome && !outcome.repaired && concept && (
        <p className="text-muted-foreground">Hint: {concept.micro_check.plain_hint}</p>
      )}

      {needsRepair && concept && (
        <form
          noValidate
          className="grid gap-2 rounded-lg border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor={`${id}-answer`} className="font-bold">
            {concept.micro_check.prompt}
          </label>
          <Textarea
            id={`${id}-answer`}
            rows={3}
            maxLength={1000}
            spellCheck={false}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="ruled text-lg"
          />
          {error && (
            <p id={`${id}-error`} className="font-bold text-penalty">
              {error}
            </p>
          )}
          <Button type="submit" className="w-fit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
            {busy ? "Checking" : "Check my answer"}
          </Button>
        </form>
      )}
    </li>
  );
}

function Exports({
  graded,
  reviews,
  profile,
  saved,
  onRemoveSaved,
}: {
  graded: Graded;
  reviews: SpacedReviewItem[];
  profile: string;
  saved: boolean;
  onRemoveSaved: () => void;
}) {
  const id = useId();
  const [alias, setAlias] = useState("");
  const [busy, setBusy] = useState<"proof" | "ics" | null>(null);
  const [status, setStatus] = useState("");
  const today = todayIso();
  const due = [...new Set(reviews.map((r) => r.due_date))];

  async function download(kind: "proof" | "ics") {
    setBusy(kind);
    try {
      if (kind === "proof") {
        const name = `marrow-proof-${today}.html`;
        saveFile(name, await proofHtml(graded, alias.trim() || null), "text/html");
        setStatus(`Downloaded ${name}.`);
      } else {
        const name = `marrow-reviews-${today}.ics`;
        saveFile(name, await reviewIcs(graded, today), "text/calendar");
        setStatus(`Downloaded ${name}. Open it to add the reminders to your calendar.`);
      }
    } catch {
      setStatus("The download did not work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="res-keep" className="grid gap-4">
      <h3 id="res-keep" className="text-2xl font-bold">
        Keep your progress
      </h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-3 rounded-xl border bg-card p-5">
          <div className="grid gap-2">
            <label htmlFor={`${id}-alias`} className="font-bold">
              Name on the proof (optional)
            </label>
            <Input
              id={`${id}-alias`}
              value={alias}
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setAlias(e.target.value)}
            />
          </div>
          <Button onClick={() => download("proof")} disabled={busy !== null} className="w-fit">
            {busy === "proof" ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <FileDown aria-hidden />}
            Download offline proof
          </Button>
          <p className="text-sm text-muted-foreground">
            One small web page with both grades and every rescued word. It opens without internet.
          </p>
        </div>
        <div className="grid content-start gap-3 rounded-xl border bg-card p-5">
          {reviews.length > 0 ? (
            <>
              <p className="font-bold">
                Practice {plural(new Set(reviews.map((r) => r.concept_id)).size, "idea")} again on{" "}
                {due.map(formatDay).join(" and ")}.
              </p>
              <Button variant="outline" onClick={() => download("ics")} disabled={busy !== null} className="w-fit">
                {busy === "ics" ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <CalendarPlus aria-hidden />}
                Add review reminders to my calendar
              </Button>
              <p className="text-sm text-muted-foreground">
                Spacing practice 3 and 7 days apart helps memories last.
              </p>
            </>
          ) : (
            <p className="font-bold">Nothing to schedule: every idea is mastered.</p>
          )}
        </div>
      </div>
      <p className="text-muted-foreground">
        {saved ? (
          <>
            Saved on this device for <strong className="text-foreground">{profile}</strong>.{" "}
            <Link href="/review" className="font-bold text-link underline underline-offset-4">
              Open your review queue
            </Link>{" "}
            or{" "}
            <button type="button" onClick={onRemoveSaved} className="font-bold text-link underline underline-offset-4">
              remove this session from the device
            </button>
            .
          </>
        ) : (
          "This session is not saved on this device."
        )}
      </p>
      <p role="status" className="font-bold">
        {status}
      </p>
    </section>
  );
}
