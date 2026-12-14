"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, RotateCcw } from "lucide-react";
import { ConnectionBadge } from "@/components/connection-badge";
import { StepConfidence } from "@/components/studio/step-confidence";
import { StepRead } from "@/components/studio/step-read";
import { StepRecall, wordCount } from "@/components/studio/step-recall";
import { StepResults } from "@/components/studio/step-results";
import type { Lesson, Method } from "@/components/studio/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { RepairOutcome, SpacedReviewItem } from "@/lib/api/types";
import { checkServer } from "@/lib/connection";
import { findPack, personas } from "@/lib/engine";
import {
  gradeRecall,
  OFFLINE_NOTICE,
  repairConcepts,
  reviewSchedule,
  type Graded,
} from "@/lib/grading";
import { removeSession, saveSession, todayIso, useDevice } from "@/lib/store";
import { cn } from "@/lib/utils";

type Step = 1 | 2 | 3 | 4;

const STEPS = ["Read", "Recall", "Confidence", "Results"] as const;
const HEADINGS: Record<Step, string> = {
  1: "Read the lesson",
  2: "Recall from memory",
  3: "How confident are you that you remembered the main ideas?",
  4: "Results and fixes",
};
const INSTRUCTIONS: Record<Step, string> = {
  1: "Pick a lesson and read it carefully. When you are ready, hide it and start recalling.",
  2: "Choose how you want to answer, then explain everything you remember.",
  3: "Choose before you see any grade. Comparing your guess with your score shows how well you judge your own memory.",
  4: "Compare both grades, then fix any idea Marrow marked as a gap.",
};

function fromPersona(id: string | null) {
  const persona = personas().find((p) => p.id === id);
  const pack = persona && findPack(persona.study_pack_id);
  if (!persona || !pack) {
    return { step: 1 as Step, lesson: null, text: "", method: "keyboard" as Method, jol: 50, sample: null, sampleId: null };
  }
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

export function Studio() {
  const router = useRouter();
  const params = useSearchParams();
  const [init] = useState(() => fromPersona(params.get("persona")));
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
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ lesson?: string; recall?: string; grade?: string }>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const device = useDevice();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const firstRender = useRef(true);
  const started = useRef(false);
  // One saved entry per study session: re-grading or opening the same sample again replaces it.
  const sessionId = useRef<string | null>(init.sampleId ? `sample-${init.sampleId}` : null);

  function persist(g: Graded, r: SpacedReviewItem[], label = sample) {
    const rep = g.sealed.report;
    const id = (sessionId.current ??= rep.audit_id);
    saveSession({
      id,
      savedAt: new Date().toISOString(),
      packTitle: label ? `${rep.study_pack_title} (sample: ${label})` : rep.study_pack_title,
      rigidScore: rep.rigid_baseline.score,
      meaningScore: rep.meaning_score,
      updatedScore: g.sealed.repair.updated_score,
      reviews: r.map((item) => ({ ...item, done: false })),
    });
    setSavedId(id);
  }

  async function grade(l: Lesson, t: string, m: Method, j: number, label: string | null) {
    setBusy(true);
    setErrors({});
    await finishGrade(l, t, m, j, label);
  }

  async function finishGrade(l: Lesson, t: string, m: Method, j: number, label: string | null) {
    try {
      const g = await gradeRecall({ pack: l.pack, lessonSource: l.source, recallText: t, channel: m, jol: j });
      const r = reviewSchedule(g, todayIso());
      setGraded(g);
      setOutcomes({});
      setReviews(r);
      setNotice(g.source === "device" ? OFFLINE_NOTICE : null);
      persist(g, r, label);
      setStep(4);
    } catch (err) {
      setErrors({ grade: err instanceof Error ? err.message : "Grading did not work. Try again." });
      setStep(3);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void checkServer();
    if (init.step === 4 && init.lesson) void finishGrade(init.lesson, init.text, init.method, init.jol, init.sample);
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

  async function repair(conceptId: string, answer: string): Promise<string | null> {
    if (!graded) return null;
    try {
      const res = await repairConcepts(graded, [{ concept_id: conceptId, answer_text: answer }], todayIso());
      setGraded(res.graded);
      setOutcomes((o) => ({ ...o, ...Object.fromEntries(res.outcomes.map((x) => [x.concept_id, x])) }));
      setReviews(res.reviews);
      if (savedId) persist(res.graded, res.reviews);
      if (res.graded.source === "device" && graded.source === "server") setNotice(OFFLINE_NOTICE);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Marrow could not check this answer. Try again.";
    }
  }

  function next() {
    if (step === 1) {
      if (!lesson) return setErrors({ lesson: "Choose a lesson, or build one from your notes." });
      setErrors({});
      return setStep(2);
    }
    if (step === 2) {
      if (wordCount(text) < 4) {
        setErrors({
          recall: "Write at least one full sentence about what you remember, or choose Load a sample recall.",
        });
        textRef.current?.focus();
        return;
      }
      setErrors({});
      return setStep(3);
    }
    if (step === 3 && lesson) void grade(lesson, text, method, jol, sample);
  }

  function startOver() {
    setStep(1);
    setLesson(null);
    setText("");
    setMethod("keyboard");
    setJol(50);
    setSample(null);
    setGraded(null);
    setOutcomes({});
    setReviews([]);
    setNotice(null);
    setErrors({});
    setSavedId(null);
    sessionId.current = null;
    router.replace("/studio");
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">Study session</h1>
        <div className="flex flex-wrap items-center gap-3">
          <ConnectionBadge />
          <Button variant="ghost" onClick={startOver}>
            <RotateCcw aria-hidden />
            Start over
          </Button>
        </div>
      </div>

      {sample && (
        <p className="rounded-lg border border-border-strong/40 bg-secondary p-4">
          You are viewing <strong>{sample}&rsquo;s synthetic sample</strong>. Edit the recall, fix
          the gaps, or start over with your own lesson.
        </p>
      )}

      <nav aria-label="Study steps">
        <ol className="grid grid-cols-4 gap-2">
          {STEPS.map((label, i) => {
            const n = (i + 1) as Step;
            const done = n < step || (n === 4 && graded !== null && step !== 4);
            const reachable = n < step || (n === 4 && graded !== null);
            const body = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "tabular-nums grid size-8 place-items-center rounded-full border-2 font-bold",
                    n === step
                      ? "border-primary bg-primary text-primary-foreground"
                      : done
                        ? "border-primary text-primary"
                        : "border-input text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-4" /> : n}
                </span>
                <span className="text-sm font-bold sm:text-base">{label}</span>
                <span className="sr-only">
                  {n === step ? ", current step" : done ? ", done" : ", not started"}
                </span>
              </>
            );
            const base = "flex min-h-14 flex-col items-center gap-1 rounded-lg px-1 py-2 text-center sm:flex-row sm:gap-2 sm:text-left";
            return (
              <li key={label} className={cn("border-t-4", n <= step ? "border-primary" : "border-border")}>
                {reachable && n !== step ? (
                  <button type="button" onClick={() => setStep(n)} className={cn(base, "w-full hover:bg-muted")}>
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
          <p className="font-bold text-muted-foreground">Step {step} of 4</p>
          <h2
            id="step-heading"
            ref={headingRef}
            tabIndex={-1}
            className="mt-1 text-2xl font-extrabold sm:text-3xl"
          >
            {HEADINGS[step]}
          </h2>
          <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">{INSTRUCTIONS[step]}</p>
        </div>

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
            onText={(t) => {
              setText(t);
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
              recallText={text}
              outcomes={outcomes}
              reviews={reviews}
              notice={notice}
              profile={device.profile}
              saved={savedId !== null}
              onRepair={repair}
              onEditRecall={() => setStep(2)}
              onRemoveSaved={() => {
                if (savedId) removeSession(savedId);
                setSavedId(null);
              }}
            />
          ) : (
            <div className="grid gap-4" aria-busy="true">
              <p role="status" className="flex items-center gap-2 font-bold">
                <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
                Checking the recall
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-36 rounded-xl" />
                <Skeleton className="h-36 rounded-xl" />
              </div>
              <Skeleton className="h-24 rounded-xl" />
            </div>
          ))}

        {(errors.lesson || errors.grade) && (
          <p role="alert" className="font-bold text-penalty">
            {errors.lesson ?? errors.grade}
          </p>
        )}

        {step < 4 && (
          <div className="flex flex-wrap-reverse items-center justify-between gap-3 border-t pt-6">
            {step > 1 ? (
              <Button variant="outline" onClick={() => setStep((step - 1) as Step)}>
                <ArrowLeft aria-hidden />
                Back
              </Button>
            ) : (
              <span />
            )}
            <Button size="lg" onClick={next} disabled={busy}>
              {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
              {step === 1 && "Hide notes and start recall"}
              {step === 2 && "Next: rate your confidence"}
              {step === 3 && (busy ? "Checking your understanding" : "Check my understanding")}
              {!busy && <ArrowRight aria-hidden />}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
