"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { ConnectionBadge } from "@/components/connection-badge";
import { StepConfidence } from "@/components/studio/step-confidence";
import { StepRead, notesKey } from "@/components/studio/step-read";
import { StepRecall, meaningWords, onlyUnsure } from "@/components/studio/step-recall";
import { StepResults } from "@/components/studio/step-results";
import type { Lesson, Method, Notes, ReadTab } from "@/components/studio/types";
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
import { Skeleton } from "@/components/ui/skeleton";
import type { RepairAnswer, RepairOutcome, SpacedReviewItem } from "@/lib/api/types";
import { checkServer, isOffline, useConnection } from "@/lib/connection";
import { beginDraft, clearDraft, publishDraft, readDraft, saveDraftAnswer, type Draft } from "@/lib/draft";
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

interface Start {
  step: Step;
  lesson: Lesson | null;
  readTab: ReadTab;
  notes: Notes;
  notesBuilt: string | null;
  text: string;
  method: Method;
  jol: number | null;
  sample: string | null;
  sampleId: string | null;
  /** The sample's own recall, to tell an edited sample from the original. */
  sampleText: string | undefined;
  unknownLink: boolean;
  sessionId: string | null;
  savedId: string | null;
  repairs: RepairAnswer[];
}

const NO_NOTES: Notes = { title: "", text: "" };

function fromQuery(personaId: string | null, packId: string | null): Start {
  const persona = personas().find((p) => p.id === personaId);
  const pack = persona ? findPack(persona.study_pack_id) : packId ? findPack(packId) : undefined;
  const fresh = { readTab: "samples" as const, notes: NO_NOTES, notesBuilt: null, savedId: null, repairs: [] };
  if (persona && pack) {
    return {
      ...fresh,
      step: 4,
      lesson: { pack, source: "bundled" },
      text: persona.recall_text,
      method: persona.channel === "synthetic_sample" ? "keyboard" : persona.channel,
      jol: persona.jol_confidence,
      sample: persona.name,
      sampleId: persona.id,
      sampleText: persona.recall_text,
      unknownLink: false,
      // One saved entry per sample: saving the same sample again replaces it.
      sessionId: `sample-${persona.id}`,
    };
  }
  return {
    ...fresh,
    step: 1,
    lesson: pack ? { pack, source: "bundled" } : null,
    text: "",
    method: "keyboard",
    jol: null,
    sample: null,
    sampleId: null,
    sampleText: undefined,
    // A link to a sample or lesson that does not exist says so instead of opening a blank session.
    unknownLink: (personaId !== null && !persona) || (packId !== null && !pack),
    sessionId: null,
  };
}

function fromDraft(d: Draft): Start {
  const pack = d.lesson?.source === "bundled" ? findPack(d.lesson.packId) : d.lesson?.pack;
  const lesson: Lesson | null = pack && d.lesson ? { pack, source: d.lesson.source } : null;
  return {
    step: !lesson ? 1 : d.step === 4 && d.jol === null ? 3 : d.step,
    lesson,
    readTab: d.readTab,
    notes: { title: d.notesTitle, text: d.notesText },
    notesBuilt: d.notesBuilt,
    text: d.text,
    method: d.method,
    jol: d.jol,
    sample: d.sample?.name ?? null,
    sampleId: d.sample?.id ?? null,
    sampleText: personas().find((p) => p.id === d.sample?.id)?.recall_text,
    unknownLink: false,
    sessionId: d.sessionId,
    savedId: d.savedId,
    repairs: d.repairs,
  };
}

/** Brings the step label and heading out from under the sticky header; `always` lines them up at the top. */
function reveal(intro: HTMLElement | null, heading: HTMLElement | null, always: boolean) {
  if (!intro) return;
  const clear = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const hidden =
    intro.getBoundingClientRect().top < clear || (heading?.getBoundingClientRect().bottom ?? 0) > window.innerHeight;
  if (always || hidden) intro.scrollIntoView({ block: "start" });
}

/** Keyed by the query, so a new sample or lesson link starts its own session. */
export function Studio() {
  const query = useSearchParams().toString();
  const [firstQuery] = useState(query);
  // An unfinished session of this tab is offered back first: when the studio opens, and when a
  // studio link replaces the session in place (Start over clears the draft before it does).
  const [offer, setOffer] = useState(readDraft);
  const [hadOffer] = useState(offer !== null);
  const [restore, setRestore] = useState<{ query: string; draft: Draft } | null>(null);
  const [offeredFor, setOfferedFor] = useState(query);
  if (query !== offeredFor) {
    setOfferedFor(query);
    setOffer(readDraft());
  }
  if (offer) {
    return (
      <ResumeOffer
        draft={offer}
        onContinue={() => {
          setRestore({ query, draft: offer });
          setOffer(null);
        }}
        onStartNew={() => {
          clearDraft();
          setOffer(null);
        }}
      />
    );
  }
  return (
    <Session
      key={query}
      focusOnMount={query !== firstQuery || hadOffer}
      restore={restore?.query === query ? restore.draft : null}
    />
  );
}

function ResumeOffer({
  draft,
  onContinue,
  onStartNew,
}: {
  draft: Draft;
  onContinue: () => void;
  onStartNew: () => void;
}) {
  const { t } = useT();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const pack = draft.lesson?.source === "bundled" ? findPack(draft.lesson.packId) : draft.lesson?.pack;
  const title = pack?.title ?? draft.notesTitle.trim();
  const time = new Intl.DateTimeFormat(t.localeTag, { weekday: "long", hour: "numeric", minute: "2-digit" }).format(
    new Date(draft.savedAt),
  );
  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-3xl font-extrabold sm:text-4xl">{t.studio.h1}</h1>
      <section aria-labelledby="resume-heading" className="grid max-w-2xl gap-4 rounded-2xl border bg-card p-5 sm:p-7">
        <h2 id="resume-heading" ref={headingRef} tabIndex={-1} className="text-2xl font-bold">
          {t.studio.resume.title}
        </h2>
        <div>
          <p className="text-lg font-bold" lang={draft.lesson?.source === "bundled" && pack ? "en" : undefined}>
            {title || t.studio.resume.noLesson}
          </p>
          <p className="text-muted-foreground">
            {t.studio.stepOf(draft.step, t.studio.steps[draft.step - 1])} · {t.studio.resume.savedAt(time)}
          </p>
        </div>
        <p>{t.studio.resume.note}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" size="lg" onClick={onContinue}>
            {t.studio.resume.continue}
          </Button>
          <Button type="button" size="lg" variant="outline" onClick={onStartNew}>
            {t.studio.resume.startNew}
          </Button>
        </div>
      </section>
    </div>
  );
}

function Session({ focusOnMount, restore }: { focusOnMount: boolean; restore: Draft | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useT();
  const [init] = useState(() => {
    beginDraft(restore);
    return restore ? fromDraft(restore) : fromQuery(params.get("persona"), params.get("pack"));
  });
  const [step, setStep] = useState<Step>(init.step);
  const [lesson, setLesson] = useState<Lesson | null>(init.lesson);
  const [readTab, setReadTab] = useState<ReadTab>(init.readTab);
  const [notes, setNotes] = useState<Notes>(init.notes);
  const [notesBuilt, setNotesBuilt] = useState<string | null>(init.notesBuilt);
  const [text, setText] = useState(init.text);
  const [method, setMethod] = useState<Method>(init.method);
  const [hideSpelling, setHideSpelling] = useState(true);
  const [jol, setJol] = useState<number | null>(init.jol);
  const [sample, setSample] = useState<string | null>(init.sample);
  const [unknownLink, setUnknownLink] = useState(init.unknownLink);
  const [graded, setGraded] = useState<Graded | null>(null);
  const [gradedText, setGradedText] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, RepairOutcome>>({});
  const [reviews, setReviews] = useState<SpacedReviewItem[]>([]);
  const [busy, setBusy] = useState(init.step === 4);
  const [photoReading, setPhotoReading] = useState(false);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const connection = useConnection();
  const [errors, setErrors] = useState<{
    lesson?: boolean;
    recall?: boolean;
    unsure?: boolean;
    jol?: boolean;
    grade?: boolean;
  }>({});
  const [savedId, setSavedIdState] = useState<string | null>(init.savedId);
  const [confirmReset, setConfirmReset] = useState(false);
  const [stepTransitions, setStepTransitions] = useState(0);
  const [resets, setResets] = useState(0);
  const device = useDevice();
  const introRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const jolRef = useRef<HTMLSpanElement>(null);
  const resetConfirmed = useRef(false);
  // A session that replaces another one (Start over on a sample link) takes focus like a step change.
  const firstRender = useRef(!focusOnMount);
  const started = useRef(false);
  // One saved entry per study session: re-grading or saving the same sample again replaces it.
  const sessionId = useRef<string | null>(init.sessionId);
  // Replies that come back late read these instead of the state they started with.
  const generation = useRef(0);
  const shown = useRef<Graded | null>(null);
  const savedRef = useRef<string | null>(init.savedId);
  const repairs = useRef<Promise<unknown>>(Promise.resolve());
  // Practice answers checked since the last grade, kept in the draft to bring the result back.
  const repairLog = useRef<RepairAnswer[]>([]);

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
    // A sample joins the review queue only when the learner saves it; a saved one stays current.
    await finishGrade(l, val, m, j, label, !label || savedRef.current !== null);
  }

  async function finishGrade(
    l: Lesson,
    val: string,
    m: Method,
    j: number,
    label: string | null,
    save: boolean,
    replay: RepairAnswer[] = [],
  ) {
    try {
      const { graded: g, signed } = gradeRecall({ pack: l.pack, lessonSource: l.source, recallText: val, channel: m, jol: j });
      const mine = newSession();
      const r = reviewSchedule(g, todayIso());
      show(g);
      setGradedText(val);
      setOutcomes({});
      setReviews(r);
      setOfflineFallback(false);
      repairLog.current = [];
      if (save) persist(g, r, label);
      goToStep(4);
      // A restored session gets its checked practice answers back, in their order.
      for (const a of replay) void repair(a.concept_id, a.answer_text);
      void signed.then((server) => {
        if (generation.current !== mine) return; // graded again or started over since
        // Keep the device result if the learner already repaired it; the numbers are the same.
        if (server && shown.current === g) show(server);
        // The notice appears only when the network really failed, never for a slow server.
        setOfflineFallback(!server && isOffline());
        if (server) void checkServer();
      });
    } catch {
      setErrors({ grade: true });
      goToStep(3);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (init.step === 4 && init.lesson && init.jol !== null) {
      // A sample link grades straight away, unsaved; a restored session is graded again the same way.
      void finishGrade(
        init.lesson,
        init.text,
        init.method,
        init.jol,
        init.sample,
        restore !== null && init.savedId !== null,
        init.repairs,
      );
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
    reveal(introRef.current, headingRef.current, false);
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  // Results open at the step label, so the two scores are on the first screen of a phone,
  // also when a sample link grades straight away.
  const resultsReady = step === 4 && graded !== null && !busy;
  useEffect(() => {
    if (resultsReady) reveal(introRef.current, headingRef.current, true);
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
        repairLog.current = [...repairLog.current, { concept_id: conceptId, answer_text: answer }];
        // A closed idea leaves no typed answer to keep.
        for (const x of res.outcomes) if (x.repaired) saveDraftAnswer(x.concept_id, "");
        setOutcomes((o) => ({ ...o, ...Object.fromEntries(res.outcomes.map((x) => [x.concept_id, x])) }));
        setReviews(res.reviews);
        if (savedRef.current) persist(res.graded, res.reviews);
        if (res.graded.source === "device" && base.source === "server") setOfflineFallback(isOffline());
        return null;
      } catch {
        return t.studio.errRepair;
      }
    });
    repairs.current = run;
    return run;
  }

  const typedRecall = text.trim() !== "" && text !== init.sampleText;
  const notesTyped = notes.title.trim() !== "" || notes.text.trim() !== "";
  const copied = graded?.sealed.report.anti_gaming_flags.includes("copied_from_lesson") ?? false;
  const finished =
    step === 4 &&
    graded !== null &&
    !busy &&
    !copied &&
    graded.sealed.report.concept_results.every((c) => c.status === "mastered" || outcomes[c.concept_id]?.repaired);
  // Words not graded or built yet would go with the tab: the browser asks before it closes.
  const unsaved = (typedRecall && text !== gradedText) || (notesTyped && notesKey(notes) !== notesBuilt);

  // The draft follows every change; a finished session leaves nothing to come back to.
  useEffect(() => {
    publishDraft(
      {
        step,
        readTab,
        lesson:
          lesson &&
          (lesson.source === "bundled"
            ? { source: "bundled", packId: lesson.pack.id }
            : { source: "learner_notes", pack: lesson.pack }),
        sample: sample && init.sampleId ? { id: init.sampleId, name: sample } : null,
        method,
        text,
        notesTitle: notes.title,
        notesText: notes.text,
        notesBuilt,
        jol,
        sessionId: sessionId.current,
        savedId,
        repairs: repairLog.current,
      },
      !finished && (typedRecall || notesTyped || lesson?.source === "learner_notes" || repairLog.current.length > 0),
    );
  });

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function next() {
    if (step === 1) {
      if (!lesson) {
        setErrors({ lesson: true });
        document
          .querySelector<HTMLElement>(readTab === "notes" ? "#read-notes input" : "#read-samples [role=radio]")
          ?.focus();
        return;
      }
      setErrors({});
      return goToStep(2);
    }
    if (step === 2) {
      if (photoReading) return;
      // "I don't remember" alone sends the learner back to the lesson, not to a sample.
      const unsure = onlyUnsure(text);
      if (unsure || meaningWords(text) < 4) {
        setErrors({ recall: true, unsure });
        textRef.current?.focus();
        return;
      }
      setErrors({});
      return goToStep(3);
    }
    if (step === 3 && lesson) {
      if (jol === null) {
        setErrors({ jol: true });
        jolRef.current?.focus();
        return;
      }
      void grade(lesson, text, method, jol, sample);
    }
  }

  function executeStartOver() {
    newSession();
    clearDraft();
    setConfirmReset(false);
    goToStep(1);
    setResets((n) => n + 1);
    setLesson(null);
    setReadTab("samples");
    setNotes(NO_NOTES);
    setNotesBuilt(null);
    setText("");
    setMethod("keyboard");
    setJol(null);
    setSample(null);
    setUnknownLink(false);
    show(null);
    setGradedText(null);
    setOutcomes({});
    setReviews([]);
    setOfflineFallback(false);
    setErrors({});
    setSavedId(null);
    sessionId.current = null;
    repairLog.current = [];
    router.replace("/studio");
  }

  const sampleBanner = sample ? t.studio.viewingSample(sample) : null;
  const waitingForPhoto = step === 2 && photoReading;

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{t.studio.h1}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <ConnectionBadge />
          {/* Asks first only when there is something to lose; Cancel returns focus to this button. */}
          <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                onClick={(e) => {
                  if (text.trim() || notesTyped || graded !== null) return;
                  e.preventDefault();
                  executeStartOver();
                }}
              >
                <RotateCcw aria-hidden />
                {t.studio.startOver}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent
              onCloseAutoFocus={(e) => {
                if (!resetConfirmed.current) return;
                // After a confirmed Start over, the new session's heading takes focus, not the button.
                resetConfirmed.current = false;
                e.preventDefault();
                headingRef.current?.focus();
              }}
            >
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-bold">{t.studio.resetDialog.title}</AlertDialogTitle>
                <AlertDialogDescription className="text-base text-muted-foreground">
                  {t.studio.resetDialog.body}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.studio.resetDialog.cancel}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => {
                    resetConfirmed.current = true;
                    executeStartOver();
                  }}
                >
                  {t.studio.resetDialog.confirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {sampleBanner && (
        <p className="rounded-xl border border-border-strong/40 bg-secondary p-4">
          {sampleBanner.prefix}
          <strong>{sampleBanner.bold}</strong>
          {sampleBanner.suffix}
        </p>
      )}

      {unknownLink && (
        <p className="rounded-xl border border-blindspot/30 bg-blindspot-surface p-4">{t.studio.unknownLink}</p>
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
                {/* Seen, not read: the line below names the step once, with its state. */}
                <span aria-hidden className="hidden text-sm font-bold min-[430px]:inline sm:text-base">
                  {label}
                </span>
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
        <div ref={introRef}>
          <p className="font-bold text-muted-foreground">{t.studio.stepOf(step, t.studio.steps[step - 1])}</p>
          <h2 id="step-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-2xl font-bold sm:text-3xl">
            {t.studio.headings[step]}
          </h2>
          {/* One size smaller on a phone, so the step label and the results both fit the first screen. */}
          <p className="mt-2 max-w-[65ch] text-base text-muted-foreground sm:text-lg">{t.studio.instructions[step]}</p>
        </div>

        <motion.div
          key={`${step}.${resets}`}
          initial={stepTransitions > 0 ? { y: 6 } : false}
          animate={{ y: 0 }}
          transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
        >
          {step === 1 && (
            <StepRead
              lesson={lesson}
              onLesson={(l, builtFrom) => {
                if (l.pack.id !== lesson?.pack.id) sessionId.current = null;
                setLesson(l);
                setSample(null);
                setUnknownLink(false);
                setErrors({});
                if (builtFrom !== undefined) setNotesBuilt(builtFrom);
              }}
              tab={readTab}
              onTab={(tab) => {
                setReadTab(tab);
                setErrors({});
              }}
              notes={notes}
              onNotes={setNotes}
              notesBuilt={notesBuilt}
              lessonError={errors.lesson ?? false}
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
              onMethod={(m) => {
                setMethod(m);
                setErrors({});
              }}
              hideSpelling={hideSpelling}
              onHideSpelling={setHideSpelling}
              tooShort={errors.recall ?? false}
              unsure={errors.unsure ?? false}
              textRef={textRef}
              photoReading={photoReading}
              onPhotoReading={setPhotoReading}
            />
          )}
          {step === 3 && (
            <StepConfidence
              jol={jol}
              onJol={(value) => {
                setJol(value);
                if (errors.jol) setErrors({});
              }}
              error={errors.jol ?? false}
              thumbRef={jolRef}
            />
          )}
          {step === 4 &&
            (graded && !busy ? (
              <StepResults
                graded={graded}
                recallSource={sample ? (text === init.sampleText ? "sample" : "edited") : "session"}
                recallText={text}
                outcomes={outcomes}
                reviews={reviews}
                notice={offlineFallback
                  ? (connection === "offline" ? t.studio.offlineNotice : t.studio.localResult)
                  : null}
                profile={device.profile}
                saved={savedId !== null}
                onSave={() => graded && persist(graded, reviews)}
                onRepair={repair}
                onEditRecall={() => {
                  // A new recall gets a new judgment of confidence, not the old one.
                  setJol(null);
                  goToStep(2);
                }}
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

        <p id="step-error" role="alert" className="font-bold text-penalty empty:sr-only">
          {errors.lesson
            ? readTab === "notes"
              ? t.studio.errLessonNotes
              : t.studio.errLesson
            : errors.grade
              ? t.studio.errGrade
              : null}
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
              disabled={busy || waitingForPhoto}
            >
              {(busy || waitingForPhoto) && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
              {step === 1 && t.studio.nextStep1}
              {step === 2 && (waitingForPhoto ? t.studio.waitForReading : t.studio.nextStep2)}
              {step === 3 && (busy ? t.studio.nextStep3Busy : t.studio.nextStep3)}
              {!busy && !waitingForPhoto && <ArrowRight aria-hidden />}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
