"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { ConnectionBadge } from "@/components/connection-badge";
import { StepConfidence } from "@/components/studio/step-confidence";
import { StepRead } from "@/components/studio/step-read";
import { StepRecall, meaningWords } from "@/components/studio/step-recall";
import { StepResults } from "@/components/studio/step-results";
import type { Lesson, Method } from "@/components/studio/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { RepairOutcome, SpacedReviewItem } from "@/lib/api/types";
import { checkServer, isOffline, useConnection } from "@/lib/connection";
import { findPack, personas } from "@/lib/engine";
import {
  gradeRecall,
  repairConcepts,
  reviewSchedule,
  type Graded,
} from "@/lib/grading";
import { useT } from "@/lib/i18n";
import { removeSession, saveSession, todayIso, useDevice } from "@/lib/store";
import { cn } from "@/lib/utils";

type Step = 1 | 2 | 3 | 4;

function fromQuery(personaId: string | null, packId: string | null) {
  const persona = personas().find((p) => p.id === personaId);
  const pack = persona ? findPack(persona.study_pack_id) : packId ? findPack(packId) : undefined;
  if (persona && pack) {
    const method: Method = persona.channel === "synthetic_sample" ? "keyboard" : persona.channel;
    return {
      step: 4 as Step,
      lesson: { pack, source: "bundled" } as Lesson,
      text: persona.recall_text,
      method,
      jol: persona.jol_confidence,
      sample: persona.name,
      sampleId: persona.id,
    };
  }
  return {
    step: 1 as Step,
    lesson: pack ? ({ pack, source: "bundled" } as Lesson) : null,
    text: "",
    method: "keyboard" as Method,
    jol: 50,
    sample: null,
    sampleId: null,
  };
}

/** Keyed by the query, so a new sample or lesson link starts its own session. */
export function Studio() {
  const query = useSearchParams().toString();
  const [firstQuery] = useState(query);
  return <Session key={query} focusOnMount={query !== firstQuery} />;
}

function Session({ focusOnMount }: { focusOnMount: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useT();
  const [init] = useState(() => fromQuery(params.get("persona"), params.get("pack")));
  const [step, setStep] = useState<Step>(init.step);
  const [lesson, setLesson] = useState<Lesson | null>(init.lesson);
  const [text, setText] = useState(init.text);
  const [method, setMethod] = useState<Method>(init.method);
  const [hideSpelling, setHideSpelling] = useState(true);
  const [jol, setJol] = useState(init.jol);
  const [sample, setSample] = useState<string | null>(init.sample);
  const [graded, setGraded] = useState<Graded | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, RepairOutcome>>({});
  const [reviews, setReviews] = useState<SpacedReviewItem[]>([]);
  const [busy, setBusy] = useState(init.step === 4);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const connection = useConnection();
  const [errors, setErrors] = useState<{ lesson?: string; recall?: string; grade?: string }>({});
  const [savedId, setSavedIdState] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [stepTransitions, setStepTransitions] = useState(0);
  const device = useDevice();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // A session that replaces another one (Start over on a sample link) takes focus like a step change.
  const firstRender = useRef(!focusOnMount);
  const started = useRef(false);
  // One saved entry per study session: re-grading or opening the same sample again replaces it.
  const sessionId = useRef<string | null>(init.sampleId ? `sample-${init.sampleId}` : null);
  // Replies that come back late read these instead of the state they started with.
  const generation = useRef(0);
  const shown = useRef<Graded | null>(null);
  const savedRef = useRef<string | null>(null);
  const repairs = useRef<Promise<unknown>>(Promise.resolve());

  function show(g: Graded | null) {
    shown.current = g;
    setGraded(g);
  }

  function setSavedId(id: string | null) {
    savedRef.current = id;
    setSavedIdState(id);
  }

  /** A new grade or Start over: replies still on their way for the old session are dropped. */
  function newSession() {
    repairs.current = Promise.resolve();
    return ++generation.current;
  }

  function goToStep(nextStep: Step) {
    setStepTransitions((n) => n + 1);
    setStep(nextStep);
  }

  function persist(g: Graded, r: SpacedReviewItem[], label = sample) {
    const rep = g.sealed.report;
    const id = (sessionId.current ??= rep.audit_id);
    saveSession({
      id,
      savedAt: new Date().toISOString(),
      packId: g.sealed.lesson_source === "bundled" ? g.sealed.pack.id : undefined,
      packTitle: rep.study_pack_title,
      sampleName: label ?? undefined,
      rigidScore: rep.rigid_baseline.score,
      meaningScore: rep.meaning_score,
      updatedScore: g.sealed.repair.updated_score,
      reviews: r.map((item) => ({ ...item, done: false })),
    });
    setSavedId(id);
  }

  async function grade(l: Lesson, val: string, m: Method, j: number, label: string | null) {
    setBusy(true);
    setErrors({});
    await finishGrade(l, val, m, j, label);
  }

  async function finishGrade(l: Lesson, val: string, m: Method, j: number, label: string | null) {
    try {
      const { graded: g, signed } = gradeRecall({ pack: l.pack, lessonSource: l.source, recallText: val, channel: m, jol: j });
      const mine = newSession();
      const r = reviewSchedule(g, todayIso());
      show(g);
      setOutcomes({});
      setReviews(r);
      setOfflineFallback(false);
      persist(g, r, label);
      goToStep(4);
      void signed.then((server) => {
        if (generation.current !== mine) return; // graded again or started over since
        // Keep the device result if the learner already repaired it; the numbers are the same.
        if (server && shown.current === g) show(server);
        // The notice appears only when the network really failed, never for a slow server.
        setOfflineFallback(!server && isOffline());
        if (server) void checkServer();
      });
    } catch (err) {
      setErrors({ grade: err instanceof Error ? err.message : t.studio.errGrade });
      goToStep(3);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (init.step === 4 && init.lesson) {
      void finishGrade(init.lesson, init.text, init.method, init.jol, init.sample);
    } else {
      void checkServer();
    }
    // Runs once: a sample link grades straight away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  // Results open at their heading, so the two scores are on the first screen of a phone,
  // also when a sample link grades straight away.
  const resultsReady = step === 4 && graded !== null && !busy;
  useEffect(() => {
    if (resultsReady) headingRef.current?.scrollIntoView({ block: "start" });
  }, [resultsReady]);

  // Answers are checked one after another, each on top of the last result, so a quick
  // second answer cannot replace the first one's result.
  function repair(conceptId: string, answer: string): Promise<string | null> {
    const mine = generation.current;
    const run = repairs.current.then(async () => {
      const base = shown.current;
      if (!base || generation.current !== mine) return null;
      try {
        const res = await repairConcepts(base, [{ concept_id: conceptId, answer_text: answer }], todayIso());
        if (generation.current !== mine) return null; // started over or graded again meanwhile
        show(res.graded);
        setOutcomes((o) => ({ ...o, ...Object.fromEntries(res.outcomes.map((x) => [x.concept_id, x])) }));
        setReviews(res.reviews);
        if (savedRef.current) persist(res.graded, res.reviews);
        if (res.graded.source === "device" && base.source === "server") setOfflineFallback(isOffline());
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : t.studio.errRepair;
      }
    });
    repairs.current = run;
    return run;
  }

  function next() {
    if (step === 1) {
      if (!lesson) return setErrors({ lesson: t.studio.errLesson });
      setErrors({});
      return goToStep(2);
    }
    if (step === 2) {
      if (meaningWords(text) < 4) {
        setErrors({ recall: t.studio.errRecall });
        textRef.current?.focus();
        return;
      }
      setErrors({});
      return goToStep(3);
    }
    if (step === 3 && lesson) void grade(lesson, text, method, jol, sample);
  }

  function executeStartOver() {
    newSession();
    setConfirmReset(false);
    goToStep(1);
    setLesson(null);
    setText("");
    setMethod("keyboard");
    setJol(50);
    setSample(null);
    show(null);
    setOutcomes({});
    setReviews([]);
    setOfflineFallback(false);
    setErrors({});
    setSavedId(null);
    sessionId.current = null;
    router.replace("/studio");
  }

  function requestStartOver() {
    if (text.trim().length > 0 || graded !== null) {
      setConfirmReset(true);
    } else {
      executeStartOver();
    }
  }

  const sampleBanner = sample ? t.studio.viewingSample(sample) : null;

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{t.studio.h1}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <ConnectionBadge />
          <Button type="button" variant="ghost" onClick={requestStartOver}>
            <RotateCcw aria-hidden />
            {t.studio.startOver}
          </Button>
        </div>
      </div>

      {sampleBanner && (
        <p className="rounded-xl border border-border-strong/40 bg-secondary p-4">
          {sampleBanner.prefix}
          <strong>{sampleBanner.bold}</strong>
          {sampleBanner.suffix}
        </p>
      )}

      <nav aria-label={t.studio.stepsNavAria}>
        <ol className="grid grid-cols-4 gap-2">
          {t.studio.steps.map((label, i) => {
            const n = (i + 1) as Step;
            const done = n < step || (n === 4 && graded !== null && step !== 4);
            const reachable = n < step || (n === 4 && graded !== null);
            const body = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "tabular-nums grid size-8 shrink-0 place-items-center rounded-full border-2 font-bold transition-colors",
                    n === step
                      ? "border-primary bg-primary text-primary-foreground"
                      : done
                        ? "border-primary text-primary"
                        : "border-input text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-4" /> : n}
                </span>
                <span className="hidden text-sm font-bold min-[430px]:inline sm:text-base">{label}</span>
                <span className="sr-only">
                  {label}
                  {n === step
                    ? t.studio.stepStatus.current
                    : done
                      ? t.studio.stepStatus.done
                      : t.studio.stepStatus.pending}
                </span>
              </>
            );
            const base =
              "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center sm:flex-row sm:justify-start sm:gap-2 sm:text-left";
            return (
              <li key={n} className={cn("border-t-4 transition-colors", n <= step ? "border-primary" : "border-border")}>
                {reachable && n !== step ? (
                  <button type="button" onClick={() => goToStep(n)} className={cn(base, "w-full hover:bg-muted")}>
                    {body}
                  </button>
                ) : (
                  <span aria-current={n === step ? "step" : undefined} className={base}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="step-heading" className="grid gap-6">
        <div>
          <p className="font-bold text-muted-foreground">{t.studio.stepOf(step, t.studio.steps[step - 1])}</p>
          <h2
            id="step-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 scroll-mt-2 text-2xl font-bold sm:text-3xl"
          >
            {t.studio.headings[step]}
          </h2>
          <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">{t.studio.instructions[step]}</p>
        </div>

        <motion.div
          key={step}
          initial={stepTransitions > 0 ? { y: 6 } : false}
          animate={{ y: 0 }}
          transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
        >
          {step === 1 && (
            <StepRead
              lesson={lesson}
              onLesson={(l) => {
                if (l.pack.id !== lesson?.pack.id) sessionId.current = null;
                setLesson(l);
                setSample(null);
                setErrors({});
              }}
            />
          )}
          {step === 2 && lesson && (
            <StepRecall
              lesson={lesson}
              text={text}
              onText={(val) => {
                setText(val);
                if (errors.recall) setErrors({});
              }}
              method={method}
              onMethod={setMethod}
              hideSpelling={hideSpelling}
              onHideSpelling={setHideSpelling}
              error={errors.recall ?? null}
              textRef={textRef}
            />
          )}
          {step === 3 && <StepConfidence jol={jol} onJol={setJol} />}
          {step === 4 &&
            (graded && !busy ? (
              <StepResults
                graded={graded}
                recallSource={sample ? (text === init.text ? "sample" : "edited") : "session"}
                recallText={text}
                outcomes={outcomes}
                reviews={reviews}
                notice={offlineFallback
                  ? (connection === "offline" ? t.studio.offlineNotice : t.studio.localResult)
                  : null}
                profile={device.profile}
                saved={savedId !== null}
                onRepair={repair}
                onEditRecall={() => goToStep(2)}
                onRemoveSaved={() => {
                  if (savedId) removeSession(savedId);
                  setSavedId(null);
                }}
              />
            ) : (
              <div className="grid gap-4" aria-busy="true">
                <p role="status" className="flex items-center gap-2 font-bold">
                  <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
                  {t.studio.checkingRecall}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Skeleton className="h-36 rounded-xl" />
                  <Skeleton className="h-36 rounded-xl" />
                </div>
                <Skeleton className="h-24 rounded-xl" />
              </div>
            ))}
        </motion.div>

        <p role="alert" className="font-bold text-penalty empty:sr-only">
          {errors.lesson ?? errors.grade}
        </p>

        {step < 4 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-6">
            {step > 1 ? (
              <Button type="button" variant="outline" onClick={() => goToStep((step - 1) as Step)}>
                <ArrowLeft aria-hidden />
                {t.studio.back}
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="button"
              size="lg"
              variant={step === 1 && !lesson ? "outline" : "default"}
              onClick={next}
              disabled={busy}
            >
              {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
              {step === 1 && t.studio.nextStep1}
              {step === 2 && t.studio.nextStep2}
              {step === 3 && (busy ? t.studio.nextStep3Busy : t.studio.nextStep3)}
              {!busy && <ArrowRight aria-hidden />}
            </Button>
          </div>
        )}
      </section>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold">{t.studio.resetDialog.title}</AlertDialogTitle>
            <AlertDialogDescription className="text-base text-muted-foreground">
              {t.studio.resetDialog.body}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.studio.resetDialog.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={executeStartOver}>
              {t.studio.resetDialog.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
