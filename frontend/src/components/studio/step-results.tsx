"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  BookmarkPlus,
  CalendarPlus,
  CheckCircle2,
  CircleDashed,
  FileDown,
  Gauge,
  LoaderCircle,
  PencilLine,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { AnnotatedText } from "@/components/results/annotated-text";
import { Feedback } from "@/components/results/feedback";
import { RescueList } from "@/components/results/rescue-list";
import { ScoreDuel } from "@/components/results/score-duel";
import { SpeakButton } from "@/components/speak-button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type {
  ConceptAuditItem,
  ConceptNode,
  ConceptStatus,
  RecallSource,
  RepairOutcome,
  SpacedReviewItem,
} from "@/lib/api/types";
import { proofHtml, reviewIcs, saveFile, type Graded } from "@/lib/grading";
import { draftAnswer, draftProofName, saveDraftAnswer, saveDraftProofName } from "@/lib/draft";
import { useT } from "@/lib/i18n";
import { stopSpeaking } from "@/lib/speech";
import { todayIso } from "@/lib/store";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<ConceptStatus, { icon: typeof CheckCircle2; box: string; text: string }> = {
  mastered: { icon: CheckCircle2, box: "border-rescued/30 bg-rescued-surface", text: "text-rescued" },
  partial: { icon: CircleDashed, box: "border-border-strong/40 bg-secondary", text: "text-foreground" },
  blind_spot: { icon: AlertTriangle, box: "border-blindspot/30 bg-blindspot-surface", text: "text-blindspot" },
};
const NOTES_FOUND_STYLE = { ...STATUS_STYLE.partial, icon: CheckCircle2 };

export function StepResults({
  graded,
  recallSource,
  recallText,
  outcomes,
  reviews,
  notice,
  profile,
  saved,
  onRepair,
  onEditRecall,
  onRemoveSaved,
  onSave,
}: {
  graded: Graded;
  recallSource: RecallSource;
  recallText: string;
  outcomes: Record<string, RepairOutcome>;
  reviews: SpacedReviewItem[];
  notice: string | null;
  profile: string;
  saved: boolean;
  onRepair: (conceptId: string, answer: string) => Promise<string | null>;
  onEditRecall: () => void;
  onRemoveSaved: () => void;
  /** Offered while the session is not saved: a sample is kept only when the learner asks. */
  onSave?: () => void;
}) {
  const { t, lang, question } = useT();
  // Practice answers still being checked: a download now would miss their scores.
  const [checking, setChecking] = useState(0);
  async function check(conceptId: string, answer: string) {
    setChecking((n) => n + 1);
    try {
      return await onRepair(conceptId, answer);
    } finally {
      setChecking((n) => n - 1);
    }
  }
  const { report, pack, repair } = graded.sealed;
  const bundled = graded.sealed.lesson_source === "bundled";
  const cal = report.calibration;
  const flags = report.anti_gaming_flags;
  const copied = flags.includes("copied_from_lesson");
  const concepts = new Map(pack.concepts.map((c) => [c.id, c]));
  const matchedExactCount = report.rigid_baseline.matched_exact_terms.length;
  const hasOpenGaps = report.concept_results.some(
    (item) => item.status !== "mastered" && !outcomes[item.concept_id]?.repaired,
  );
  // The score after practice, once an answer raised it: every summary below reads this one value.
  const practiced = repair.score_gain > 0 ? repair.updated_score : null;
  const reachedFullMastery = practiced === 100;
  const openIdeas = copied
    ? []
    : report.concept_results.filter(
        (item) => item.status !== "mastered" && !outcomes[item.concept_id]?.repaired,
      );
  const total = report.concept_results.length;
  const found = total - openIdeas.length;
  const blindSpotLeft = openIdeas.some(
    (item) => (outcomes[item.concept_id]?.status_after ?? item.status) === "blind_spot",
  );

  // What is read aloud follows the result as it stands now: the latest score, then the question
  // of the next open idea. The lesson's answer is never part of it.
  const next = openIdeas[0] && concepts.get(openIdeas[0].concept_id)?.micro_check.prompt;
  const attempted = Object.keys(outcomes).length > 0;
  const translatedPrompt = next && question(next);
  const selfCheck = !bundled && !copied
    ? report.concept_results.find((item) => item.status === "mastered" && item.evidence_quote)
    : undefined;
  const speakIndonesian = lang === "id" && (!next || !!translatedPrompt);
  const spoken = speakIndonesian ? [
    bundled ? "" : t.studio.results.ownNotesCheck,
    `Skor awal Marrow ${report.meaning_score} persen. Penilai ejaan ketat memberi ${report.rigid_baseline.score} persen.`,
    practiced != null
      ? `Setelah latihan, skormu ${practiced} persen, naik ${repair.score_gain} poin. Istilah kunci kini ditemukan untuk ${found} dari ${total} gagasan.`
      : "",
    flags.length
      ? t.labels.flagAdvice[flags[0]]
      : translatedPrompt
        ? `Pertanyaan berikutnya. ${translatedPrompt}`
        : attempted
          ? "Semua pertanyaan sudah dijawab."
          : "",
  ].filter(Boolean).join(" ") : [
    bundled ? "" : t.studio.results.ownNotesCheck,
    report.tts_summary.replace(/ Next, (practice this idea|answer this question): .*$/, ""),
    practiced != null
      ? `After your practice answers, the score is ${practiced} percent, up ${repair.score_gain} ${repair.score_gain === 1 ? "point" : "points"}, with key terms found for ${found} of ${total} ideas.`
      : "",
    flags.length ? "" : next ? `Next, answer this question: ${next}` : attempted ? "No idea is left open." : "",
  ]
    .filter(Boolean)
    .join(" ");
  // A result that changed makes the reading in progress out of date.
  useEffect(() => () => stopSpeaking(), [spoken]);

  // When an answer closes an idea its form goes away: move on to the next question, or to the
  // summary when none is left, so keyboard and screen reader users are not dropped at the top.
  const openCount = useRef(openIdeas.length);
  const nextId = openIdeas[0]?.concept_id;
  useEffect(() => {
    if (openIdeas.length < openCount.current) {
      document.getElementById(nextId ? `answer-${nextId}` : "res-summary")?.focus();
    }
    openCount.current = openIdeas.length;
  }, [openIdeas.length, nextId]);

  return (
    <div className="grid gap-10">
      {notice && (
        <p className="flex max-w-[65ch] items-start gap-3 rounded-xl border border-blindspot/30 bg-blindspot-surface p-4">
          <ShieldAlert aria-hidden className="mt-1 size-5 shrink-0 text-blindspot" />
          {notice}
        </p>
      )}

      {/* Keep the practice result separate from the comparison on the initial answer. */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4",
          reachedFullMastery ? "border-rescued/40 bg-rescued-surface" : "bg-card",
        )}
      >
        <div className={cn(reachedFullMastery && "flex items-start gap-3")}>
          {reachedFullMastery && <Award aria-hidden className="mt-0.5 size-5 shrink-0 text-rescued" />}
          <div>
            <p id="res-summary" tabIndex={-1} className="tabular-nums rounded-md text-lg font-bold">
              {practiced != null
                ? bundled
                  ? t.studio.results.practiceResult(practiced, repair.score_gain)
                  : t.studio.results.coveragePracticed(practiced, repair.score_gain)
                : bundled
                  ? t.studio.results.summaryLine(report.rigid_baseline.score, report.meaning_score)
                  : t.studio.results.coverage(report.meaning_score)}
            </p>
            {reachedFullMastery && <p className="mt-0.5">{t.studio.results.revisit}</p>}
          </div>
        </div>
        {openIdeas.length > 0 && (
          <Button
            type="button"
            onClick={() => document.getElementById(`answer-${openIdeas[0].concept_id}`)?.focus()}
          >
            <PencilLine aria-hidden />
            {t.studio.results.practiceNow(openIdeas.length)}
          </Button>
        )}
      </div>

      <section aria-labelledby="res-scores" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 id="res-scores" className="text-2xl font-bold">
            {bundled ? t.studio.results.twoGrades : t.studio.results.firstCoverage}
          </h3>
          <SpeakButton
            id="feedback"
            text={spoken}
            label={t.studio.results.readFeedback}
            lang={speakIndonesian ? "id-ID" : "en-US"}
          />
        </div>
        {t.studio.results.feedbackLanguageNote && (
          <p className="text-sm text-muted-foreground">{t.studio.results.feedbackLanguageNote}</p>
        )}
        <ScoreDuel
          rigid={report.rigid_baseline.score}
          meaning={report.meaning_score}
          penalized={report.rigid_baseline.penalized_tokens.length}
          flagged={flags.length > 0}
          headingLevel="h4"
        />
        {!bundled && (
          <div className="grid gap-3">
            <p className="max-w-[65ch]">{t.studio.results.ownNotesCheck}</p>
            {selfCheck && (
              <SourceCheck
                key={report.audit_id}
                quote={selfCheck.evidence_quote!}
                source={concepts.get(selfCheck.concept_id)!.plain_definition}
                onEdit={onEditRecall}
              />
            )}
          </div>
        )}
        {/* Mounted empty and filled only when an answer changes the score. */}
        <p role="status" className="sr-only">
          {practiced != null && t.studio.results.masteryAnnounced(practiced, repair.score_gain)}
        </p>
        {bundled && <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
          <Gauge aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
          <div>
            <p className="font-bold">
              {t.studio.results.calibrationLine(
                cal.jol_confidence,
                cal.meaning_score,
                t.labels.band[cal.band],
              )}
            </p>
            {/* This advice sends the learner to the blind spots below; with none left it points nowhere. */}
            {(cal.band !== "overconfident" || blindSpotLeft) && (
              <p className="mt-1 text-muted-foreground">
                {t.labels.calibrationAdvice[cal.band] ?? cal.plain_advice}
              </p>
            )}
          </div>
        </div>}
        {flags.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-blindspot/30 bg-blindspot-surface p-4">
            <AlertTriangle aria-hidden className="mt-1 size-5 shrink-0 text-blindspot" />
            <div className="grid gap-1">
              {flags.map((f) => (
                <p key={f}>{t.labels.flagAdvice[f]}</p>
              ))}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="res-read" className="grid gap-4">
        <h3 id="res-read" className="text-2xl font-bold">
          {t.studio.results.whatRead}
        </h3>
        <div className="rounded-xl border bg-card px-4 py-3">
          <AnnotatedText
            text={recallText}
            rescued={report.rescued_tokens.map((tok) => tok.learner_token)}
            className="max-w-[65ch] text-lg leading-[1.85]"
          />
        </div>
        {report.rescued_tokens.length > 0 && (
          <p className="text-muted-foreground">{t.studio.results.underlinedLine(
              report.rescued_tokens.length,
              report.rigid_baseline.penalized_tokens.length,
            )}</p>
        )}
        <RescueList tokens={report.rescued_tokens} matchedExactCount={matchedExactCount} />
        <Button type="button" variant="outline" className="w-fit" onClick={onEditRecall}>
          <PencilLine aria-hidden />
          {t.studio.results.editRecall}
        </Button>
      </section>

      <section aria-labelledby="res-ideas" className="grid gap-4">
        <h3 id="res-ideas" className="text-2xl font-bold">
          {t.studio.results.ideaByIdea}
        </h3>
        <ul className="grid gap-4">
          {report.concept_results.map((item) => (
            <ConceptCard
              key={item.concept_id}
              item={item}
              concept={concepts.get(item.concept_id)}
              outcome={outcomes[item.concept_id]}
              copied={copied}
              bundled={bundled}
              onRepair={(answer) => check(item.concept_id, answer)}
            />
          ))}
        </ul>
      </section>

      <Exports
        graded={graded}
        recallSource={recallSource}
        reviews={reviews}
        profile={profile}
        saved={saved}
        copied={copied}
        checking={checking > 0}
        hasOpenGaps={hasOpenGaps}
        onRemoveSaved={onRemoveSaved}
        onSave={onSave}
      />
    </div>
  );
}

function SourceCheck({ quote, source, onEdit }: { quote: string; source: string; onEdit: () => void }) {
  const { t } = useT();
  const copy = t.studio.results;
  const [reviewed, setReviewed] = useState(false);
  return (
    <details className="rounded-xl border border-border-strong/40 bg-card px-4">
      <summary className="cursor-pointer py-3 font-bold text-primary">{copy.selfCheck}</summary>
      <div className="grid gap-4 pb-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {[[copy.inYourWords, quote], [copy.sourceLine, source]].map(([label, text]) => (
            <figure key={label} className="grid min-w-0 content-start gap-1">
              <figcaption className="font-bold">{label}</figcaption>
              <blockquote className="border-l-4 border-primary pl-3 wrap-anywhere">{text}</blockquote>
            </figure>
          ))}
        </div>
        <p>{copy.selfPrompt}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={() => setReviewed(true)}>{copy.looksRight}</Button>
          <Button type="button" onClick={onEdit}>{copy.editCheck}</Button>
        </div>
        <p role="status" className="empty:sr-only">{reviewed ? copy.reviewed : ""}</p>
      </div>
    </details>
  );
}

function ConceptCard({
  item,
  concept,
  outcome,
  copied,
  bundled,
  onRepair,
}: {
  item: ConceptAuditItem;
  concept: ConceptNode | undefined;
  outcome: RepairOutcome | undefined;
  copied: boolean;
  bundled: boolean;
  onRepair: (answer: string) => Promise<string | null>;
}) {
  const id = useId();
  const { t, lang, question } = useT();
  const status = copied ? "partial" : (outcome?.status_after ?? item.status);
  // Notes are checked for their terms, not every meaning: a found idea stays neutral.
  const style = !bundled && status === "mastered" ? NOTES_FOUND_STYLE : STATUS_STYLE[status];
  const Icon = style.icon;
  const [answer, setAnswer] = useState(() => draftAnswer(item.concept_id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const needsRepair = !copied && item.status !== "mastered" && !outcome?.repaired;
  // The question an open idea asks; null once the idea needs no more practice.
  const open = needsRepair && concept ? concept.micro_check.prompt : null;
  const asked = open ? question(open) : null;

  async function submit() {
    // One word can fill the blank of a fill-in question: "transpiration". A formula counts each
    // letter: "I = V / R".
    const words = answer.match(answer.includes("=") ? /[\p{L}\p{N}]+/gu : /[\p{L}\p{N}]{2,}/gu);
    if ((words?.length ?? 0) < (open?.includes("[blank]") ? 1 : 2)) {
      setError(t.studio.results.repairShortErr);
      answerRef.current?.focus();
      return;
    }
    setBusy(true);
    const err = await onRepair(answer);
    setError(err);
    setBusy(false);
    if (err) answerRef.current?.focus();
  }

  return (
    <li data-status className={cn("grid gap-3 rounded-xl border p-5", style.box)}>
      <p className={cn("flex items-center gap-2 font-bold", style.text)}>
        <Icon aria-hidden className="size-5 shrink-0" />
        {copied
          ? t.studio.results.needsOwnWords
          : !bundled && status === "mastered"
            ? t.labels.notesFound
            : t.labels.status[status]}
        {outcome?.repaired && (
          <span className="font-normal text-muted-foreground">{t.studio.results.fixedJustNow}</span>
        )}
      </p>
      <h4 id={`${id}-title`} lang={lang === "id" && bundled && !asked ? "en" : undefined} className="text-xl font-bold">
        {asked ?? open ?? item.label}
      </h4>
      {item.evidence_quote && !copied && (
        <figure className="grid gap-1">
          <figcaption className="text-sm font-bold text-muted-foreground">{t.studio.results.inYourWords}</figcaption>
          <blockquote className="border-l-4 border-primary pl-3">{item.evidence_quote}</blockquote>
        </figure>
      )}
      {copied ? (
        <p>{t.studio.results.copiedCardNote}</p>
      ) : (
        !outcome && (
          <Feedback
            text={item.plain_feedback}
            question={open}
            hint={concept?.micro_check.plain_hint}
            bundled={bundled}
          />
        )
      )}

      {outcome && (
        <Feedback
          text={outcome.feedback}
          className="font-bold"
          question={open}
          hint={concept?.micro_check.plain_hint}
          bundled={bundled}
        />
      )}

      {needsRepair && concept && (
        <form
          noValidate
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Textarea
            ref={answerRef}
            id={`answer-${item.concept_id}`}
            aria-labelledby={`${id}-title`}
            rows={3}
            maxLength={1000}
            spellCheck={false}
            placeholder={t.studio.results.repairPlaceholder}
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value);
              saveDraftAnswer(item.concept_id, e.target.value);
              if (error) setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="ruled text-lg"
          />
          {/* Mounted empty so screen readers already watch it when the error text arrives. */}
          <p id={`${id}-error`} role="alert" className="font-bold text-penalty empty:sr-only">
            {error}
          </p>
          <Button type="submit" className="w-fit" disabled={busy}>
            {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
            {busy ? t.studio.results.checkingAnswer : t.studio.results.checkAnswer}
          </Button>
        </form>
      )}
    </li>
  );
}

function Exports({
  graded,
  recallSource,
  reviews,
  profile,
  saved,
  copied,
  checking,
  hasOpenGaps,
  onRemoveSaved,
  onSave,
}: {
  graded: Graded;
  recallSource: RecallSource;
  reviews: SpacedReviewItem[];
  profile: string;
  saved: boolean;
  copied: boolean;
  /** A practice answer is being checked: files wait for its score. */
  checking: boolean;
  hasOpenGaps: boolean;
  onRemoveSaved: () => void;
  onSave?: () => void;
}) {
  const id = useId();
  const { t, formatDay, displayProfile } = useT();
  const [alias, setAlias] = useState(draftProofName);
  const [busy, setBusy] = useState<"proof" | "ics" | null>(null);
  const [status, setStatus] = useState("");
  const today = todayIso();
  const due = [...new Set(reviews.map((r) => r.due_date))];
  const queueLink = useRef<HTMLAnchorElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const wasSaved = useRef(saved);
  // Saving or removing replaces the button just pressed: keep keyboard focus on what replaced it.
  useEffect(() => {
    if (saved === wasSaved.current) return;
    wasSaved.current = saved;
    (saved ? queueLink : saveButton).current?.focus();
  }, [saved]);

  async function download(kind: "proof" | "ics") {
    setBusy(kind);
    try {
      if (kind === "proof") {
        const name = `marrow-proof-${today}.html`;
        saveFile(name, await proofHtml(graded, alias.trim() || null, today, recallSource), "text/html");
        setStatus(t.studio.results.downloadedProof(name));
      } else {
        const name = `marrow-reviews-${today}.ics`;
        saveFile(name, await reviewIcs(graded, today), "text/calendar");
        setStatus(t.studio.results.downloadedIcs(name));
      }
    } catch {
      setStatus(t.studio.results.downloadFailed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="res-keep" className="grid gap-4">
      <h3 id="res-keep" className="text-2xl font-bold">
        {t.studio.results.keepProgress}
      </h3>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-3 rounded-xl border bg-card p-5">
          <div className="grid gap-2">
            <label htmlFor={`${id}-alias`} className="font-bold">
              {t.studio.results.proofNameLabel}
            </label>
            <Input
              id={`${id}-alias`}
              value={alias}
              maxLength={40}
              autoComplete="off"
              placeholder={t.studio.results.proofNamePlaceholder}
              onChange={(e) => {
                setAlias(e.target.value);
                saveDraftProofName(e.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            variant={hasOpenGaps ? "outline" : "default"}
            onClick={() => void download("proof")}
            disabled={busy !== null || checking}
            className="w-fit"
          >
            {busy === "proof" ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <FileDown aria-hidden />}
            {t.studio.results.downloadProof}
          </Button>
          <p className={cn("text-sm", checking ? "font-bold" : "text-muted-foreground")}>
            {checking ? t.studio.results.downloadWait : t.studio.results.proofHint}
          </p>
        </div>
        <div className="grid content-start gap-3 rounded-xl border bg-card p-5">
          {copied ? (
            <p className="font-bold">{t.studio.results.copiedScheduleNote}</p>
          ) : reviews.length > 0 ? (
            <>
              <p className="font-bold">
                {t.studio.results.practiceAgain(
                  new Set(reviews.map((r) => r.concept_id)).size,
                  due.map(formatDay).join(t.studio.results.andJoin),
                )}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void download("ics")}
                disabled={busy !== null || checking}
                className="w-fit"
              >
                {busy === "ics" ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <CalendarPlus aria-hidden />}
                {t.studio.results.addCalendar}
              </Button>
              <p className="text-sm text-muted-foreground">{t.studio.results.calendarHint}</p>
            </>
          ) : (
            <p className="font-bold">{t.studio.results.nothingToSchedule}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
        {/* Mounted empty, so the saved line is announced when an explicit save fills it. */}
        <p role="status" className="empty:sr-only">
          {saved && (
            <>
              {t.studio.results.savedFor}
              <strong className="text-foreground">{displayProfile(profile)}</strong>.
            </>
          )}
        </p>
        {saved ? (
          <>
            <Button asChild variant="outline" size="sm" className="min-h-11">
              <Link ref={queueLink} href="/review">
                {t.studio.results.openQueue}
              </Link>
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="min-h-11 text-destructive hover:text-destructive">
                  <Trash2 aria-hidden />
                  {t.studio.results.removeSession}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-lg font-bold">
                    {t.studio.results.removeDialogTitle}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-base text-muted-foreground">
                    {t.studio.results.removeDialogBody}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t.studio.results.removeCancel}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={onRemoveSaved}>
                    {t.studio.results.removeConfirm}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        ) : onSave ? (
          <>
            <Button ref={saveButton} type="button" variant="outline" size="sm" className="min-h-11" onClick={onSave}>
              <BookmarkPlus aria-hidden />
              {t.studio.results.saveToQueue}
            </Button>
            <p className="max-w-[65ch]">{t.studio.results.saveWhat}</p>
          </>
        ) : (
          <p>{t.studio.results.notSaved}</p>
        )}
      </div>
      <p role="status" className="font-bold">
        {status}
      </p>
    </section>
  );
}
