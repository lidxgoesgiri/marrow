"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { RadioGroup } from "radix-ui";
import { FileUp, LoaderCircle, Trash2 } from "lucide-react";
import { LessonIllustration } from "@/components/illustrations";
import { SpeakButton } from "@/components/speak-button";
import { BusyStatus, untilAborted } from "@/components/studio/busy-status";
import { FocusTimer } from "@/components/studio/focus-timer";
import type { Lesson, Notes, ReadTab } from "@/components/studio/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ApiProblem } from "@/lib/api/client";
import { bundledPacks, findPack } from "@/lib/engine";
import { buildLesson } from "@/lib/grading";
import { useT } from "@/lib/i18n";

// The server's limits for a notes file and for pasted notes.
const MAX_NOTES_BYTES = 4 * 1024 * 1024;
const MAX_NOTES_CHARS = 20_000;

/** What a lesson was built from, to notice notes edited after building. */
export const notesKey = (notes: Notes) => `${notes.title.trim()}\n${notes.text.trim()}`;

export function StepRead({
  lesson,
  onLesson,
  tab,
  onTab,
  notes,
  onNotes,
  notesBuilt,
  lessonError,
}: {
  lesson: Lesson | null;
  /** `builtFrom` is set for a lesson just built from the notes. */
  onLesson: (lesson: Lesson, builtFrom?: string) => void;
  tab: ReadTab;
  onTab: (tab: ReadTab) => void;
  notes: Notes;
  onNotes: (notes: Notes) => void;
  notesBuilt: string | null;
  lessonError: boolean;
}) {
  const { t, lang } = useT();
  const packs = bundledPacks();
  const groupId = useId();
  // Counts lessons built here, so the new lesson takes focus once and not on every return to the tab.
  const [focusToken, setFocusToken] = useState(0);
  const lessonTab: ReadTab = lesson?.source === "learner_notes" ? "notes" : "samples";
  return (
    <div className="grid gap-8">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          onTab(value as ReadTab);
          setFocusToken(0);
        }}
      >
        <TabsList aria-label={t.studio.read.tabsAria} className="w-full sm:w-fit">
          <TabsTrigger value="samples">{t.studio.read.samplesTab}</TabsTrigger>
          <TabsTrigger value="notes">{t.studio.read.notesTab}</TabsTrigger>
        </TabsList>
        <TabsContent value="samples" forceMount className="pt-4 data-[state=inactive]:hidden">
          <div id="read-samples" className="grid gap-3">
            <p id={groupId} className="font-bold">
              {t.studio.read.chooseLesson}
            </p>
            <p id={`${groupId}-help`} className="max-w-[65ch] text-muted-foreground">
              {t.studio.read.samplesHelp}
            </p>
            <RadioGroup.Root
              aria-labelledby={groupId}
              aria-describedby={`${groupId}-help${lessonError ? " step-error" : ""}`}
              aria-invalid={lessonError || undefined}
              value={lesson?.source === "bundled" ? lesson.pack.id : ""}
              onValueChange={(id) => onLesson({ pack: findPack(id)!, source: "bundled" })}
              className="grid gap-4 md:grid-cols-3"
            >
              {packs.map((p) => {
                const subject = t.subjects[p.subject] ?? p.subject;
                const level =
                  lang === "id"
                    ? "Kelas 8–10, bahasa sederhana"
                    : p.reading_level.replace("-", "\u2013");
                return (
                  <RadioGroup.Item
                    key={p.id}
                    value={p.id}
                    className="group flex flex-col overflow-hidden rounded-xl border border-input bg-card text-left transition-[border-color,background-color,box-shadow] duration-150 ease-out outline-none hover:border-border-strong hover:bg-muted/40 data-checked:border-primary data-checked:bg-muted/60 data-checked:ring-2 data-checked:ring-primary data-checked:ring-inset dark:border-border-strong"
                  >
                    <div className="w-full border-b bg-background p-2.5">
                      <LessonIllustration packId={p.id} decorative />
                    </div>
                    <div className="flex flex-1 items-start gap-3 p-4">
                      <span
                        aria-hidden
                        className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-input in-data-checked:border-primary"
                      >
                        <RadioGroup.Indicator className="size-2.5 rounded-full bg-primary" />
                      </span>
                      <span className="leading-snug">
                        <span className="block font-bold" lang="en">
                          {p.title}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {subject} · {level}
                        </span>
                        <Badge variant="secondary" className="mt-2">
                          {t.studio.read.englishBadge}
                        </Badge>
                      </span>
                    </div>
                  </RadioGroup.Item>
                );
              })}
            </RadioGroup.Root>
          </div>
        </TabsContent>
        <TabsContent value="notes" forceMount className="pt-4 data-[state=inactive]:hidden">
          <OwnNotes
            notes={notes}
            onNotes={onNotes}
            notesBuilt={notesBuilt}
            lesson={lesson}
            lessonError={lessonError}
            onLesson={(built, builtFrom) => {
              onLesson(built, builtFrom);
              setFocusToken((n) => n + 1);
            }}
          />
        </TabsContent>
      </Tabs>

      {/* Only the lesson of the open tab is shown, so a sample never sits under the notes form. */}
      {lesson && tab === lessonTab && <LessonText lesson={lesson} focusToken={focusToken} />}

      {lesson && (
        <p className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-secondary px-4 py-3">
          <span className="font-bold">{t.studio.read.activeLesson}</span>
          <span lang={lesson.source === "bundled" ? "en" : undefined}>{lesson.pack.title}</span>
          <span className="text-muted-foreground">
            ({lesson.source === "bundled" ? t.studio.read.activeSample : t.studio.read.fromYourNotes})
          </span>
        </p>
      )}
    </div>
  );
}

function LessonText({ lesson, focusToken }: { lesson: Lesson; focusToken: number }) {
  const { t } = useT();
  const { pack } = lesson;
  const subject = t.subjects[pack.subject] ?? pack.subject;
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusToken > 0) titleRef.current?.focus();
  }, [focusToken]);
  return (
    <article
      aria-labelledby="lesson-title"
      className="grid gap-5 rounded-2xl border bg-card p-5 sm:p-7"
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
        <div className="grid gap-4">
          <div>
            <p className="font-bold text-muted-foreground">
              {subject} ·{" "}
              {lesson.source === "learner_notes" ? t.studio.read.fromYourNotes : t.studio.read.syntheticLesson}
            </p>
            <h3
              id="lesson-title"
              ref={titleRef}
              tabIndex={-1}
              className="mt-1 text-2xl font-bold"
              lang={lesson.source === "bundled" ? "en" : undefined}
            >
              {pack.title}
            </h3>
          </div>
          {lesson.source === "bundled" && t.studio.read.bilingualNote && (
            <p className="max-w-[65ch] rounded-lg bg-secondary px-3.5 py-2.5 text-sm text-muted-foreground">
              {t.studio.read.bilingualNote}
            </p>
          )}
          <p
            className="max-w-[65ch] whitespace-pre-line text-lg"
            lang={lesson.source === "bundled" ? "en" : undefined}
          >
            {pack.source_text}
          </p>
        </div>
        {lesson.source === "bundled" && (
          <LessonIllustration packId={pack.id} decorative className="hidden lg:block" />
        )}
      </div>
      <div>
        <h4 className="font-bold">{t.studio.read.keyIdeas}</h4>
        <ul
          className="mt-2 grid list-disc gap-1 pl-6 marker:text-primary"
          lang={lesson.source === "bundled" ? "en" : undefined}
        >
          {pack.concepts.map((c) => (
            <li key={c.id}>{c.label}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4">
        <SpeakButton
          id="lesson"
          text={`${pack.title}. ${pack.source_text}`}
          label={t.studio.read.readAloud}
          lang={lesson.source === "bundled" ? "en-US" : undefined}
        />
        <FocusTimer />
      </div>
    </article>
  );
}

function OwnNotes({
  notes,
  onNotes,
  notesBuilt,
  lesson,
  lessonError,
  onLesson,
}: {
  notes: Notes;
  onNotes: (notes: Notes) => void;
  notesBuilt: string | null;
  lesson: Lesson | null;
  lessonError: boolean;
  onLesson: (lesson: Lesson, builtFrom: string) => void;
}) {
  const id = useId();
  const { t, formatNumber } = useT();
  const [file, setFile] = useState<File | null>(null);
  const [busySince, setBusySince] = useState<number | null>(null);
  const [error, setError] = useState<{ field: "title" | "notes"; text: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const building = useRef<AbortController | null>(null);
  // Leaving the step drops a build still on its way.
  useEffect(() => () => building.current?.abort(), []);
  const busy = busySince !== null;
  const changed = lesson?.source === "learner_notes" && notesBuilt !== null && notesBuilt !== notesKey(notes);

  function edit(next: Notes, field: "title" | "notes") {
    onNotes(next);
    setStatus("");
    if (error?.field === field) setError(null);
  }

  function clearFile() {
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    if (error?.field === "notes") setError(null);
  }

  // Server and offline problems read in the learner's language, by their code.
  function problemText(err: unknown) {
    const byCode: Record<string, string> = {
      not_enough_notes: t.studio.read.errNotEnough,
      text_or_file: t.studio.read.errBothNotesAndFile,
      encrypted_pdf: t.studio.read.errEncryptedPdf,
      scanned_pdf: t.studio.read.errScannedPdf,
      unreadable_pdf: t.studio.read.errUnreadablePdf,
      pdf_too_complex: t.studio.read.errPdfTooComplex,
      payload_too_large: t.fileChecks.notesTooBig,
      unsupported_media_type: t.fileChecks.notesWrongType,
      pdf_needs_connection: t.studio.read.errPdfOffline,
      pdf_server_busy: t.studio.read.errPdfServerBusy,
    };
    return (err instanceof ApiProblem && byCode[err.code]) || t.studio.read.errBuild;
  }

  // The two notices the server and the offline builder add, in the learner's language.
  function warningText(warning: string) {
    const cut = warning.match(/^Only the first ([\d,]+) characters were used\.$/);
    if (cut) return t.studio.read.warnCut(formatNumber(Number(cut[1].replaceAll(",", ""))));
    const few = warning.match(/^Only (\d+) key ideas were found\./);
    return few ? t.studio.read.warnFew(Number(few[1])) : warning;
  }

  async function build() {
    const title = notes.title.trim();
    const text = notes.text.trim();
    if (!title) {
      setError({ field: "title", text: t.studio.read.errTitle });
      titleRef.current?.focus();
      return;
    }
    if (!text && !file) {
      setError({ field: "notes", text: t.studio.read.errEmptyNotes });
      notesRef.current?.focus();
      return;
    }
    if (text && file) {
      setError({ field: "notes", text: t.studio.read.errBothNotesAndFile });
      notesRef.current?.focus();
      return;
    }
    const controller = new AbortController();
    building.current = controller;
    const from = notesKey(notes);
    setBusySince(Date.now());
    setError(null);
    setStatus(t.studio.read.buildingBtn);
    try {
      const { pack, warnings } = await untilAborted(
        buildLesson({ title, rawText: text || undefined, file: file ?? undefined }),
        controller.signal,
      );
      setWarnings(warnings);
      setStatus(t.studio.read.built(pack.title, pack.concepts.length));
      onLesson({ pack, source: "learner_notes" }, from);
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatus("");
      setError({ field: "notes", text: problemText(err) });
      notesRef.current?.focus();
    } finally {
      if (building.current === controller) {
        building.current = null;
        setBusySince(null);
      }
    }
  }

  function cancel() {
    building.current?.abort();
    building.current = null;
    setBusySince(null);
    setStatus(t.studio.read.stoppedBuild);
    // The Cancel button goes away with the work; the notes it mentions are the next stop.
    notesRef.current?.focus();
  }

  return (
    <div id="read-notes" className="grid max-w-2xl gap-5">
      <form
        noValidate
        aria-busy={busy || undefined}
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void build();
        }}
      >
        <div className="grid gap-2">
          <label htmlFor={`${id}-title`} className="font-bold">
            {t.studio.read.titleLabel}
          </label>
          <Input
            id={`${id}-title`}
            ref={titleRef}
            value={notes.title}
            maxLength={120}
            placeholder={t.studio.read.titlePlaceholder}
            onChange={(e) => edit({ ...notes, title: e.target.value }, "title")}
            aria-invalid={error?.field === "title" || undefined}
            aria-describedby={
              [error?.field === "title" && `${id}-error`, lessonError && "step-error"].filter(Boolean).join(" ") ||
              undefined
            }
          />
        </div>
        <div className="grid gap-2">
          <label htmlFor={`${id}-notes`} className="font-bold">
            {t.studio.read.notesLabel}
          </label>
          <p id={`${id}-notes-hint`} className="text-muted-foreground">
            {t.studio.read.notesHint}
          </p>
          <Link href="/privacy" className="w-fit font-bold text-link underline underline-offset-4">
            {t.privacyLink}
          </Link>
          <Textarea
            id={`${id}-notes`}
            ref={notesRef}
            maxLength={MAX_NOTES_CHARS}
            value={notes.text}
            placeholder={t.studio.read.notesPlaceholder}
            onChange={(e) => edit({ ...notes, text: e.target.value }, "notes")}
            aria-invalid={error?.field === "notes" || undefined}
            aria-describedby={`${id}-notes-hint ${id}-notes-count${error?.field === "notes" ? ` ${id}-error` : ""}`}
            className="max-h-120 min-h-50 overflow-y-auto"
          />
          <p id={`${id}-notes-count`} className="tabular-nums text-sm text-muted-foreground">
            {t.studio.read.notesCount(formatNumber(notes.text.length), formatNumber(MAX_NOTES_CHARS))}
          </p>
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor={`${id}-file`}
              className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-4 font-bold hover:bg-muted has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring dark:border-border-strong"
            >
              <FileUp aria-hidden className="size-5" />
              {file ? t.studio.read.chosenFile(file.name) : t.studio.read.chooseFile}
              <input
                ref={fileRef}
                id={`${id}-file`}
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                aria-describedby={`${id}-file-hint`}
                className="sr-only"
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  const problem = !chosen
                    ? null
                    : chosen.size > MAX_NOTES_BYTES
                      ? t.fileChecks.notesTooBig
                      : /\.(pdf|txt)$/i.test(chosen.name) || ["application/pdf", "text/plain"].includes(chosen.type)
                        ? null
                        : t.fileChecks.notesWrongType;
                  if (problem) {
                    e.target.value = "";
                    setFile(null);
                    setError({ field: "notes", text: problem });
                    return;
                  }
                  setFile(chosen);
                  setStatus("");
                  if (error?.field === "notes") setError(null);
                }}
              />
            </label>
            {file && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={clearFile}
              >
                <Trash2 aria-hidden />
                {t.studio.read.removeFile}
              </Button>
            )}
          </div>
          <p id={`${id}-file-hint`} className="text-sm text-muted-foreground">
            {t.studio.read.fileHint}
          </p>
        </div>
        <p id={`${id}-error`} role="alert" className="font-bold text-penalty empty:sr-only">
          {error?.text}
        </p>
        {changed && (
          <p id={`${id}-changed`} className="font-bold text-blindspot">
            {t.studio.read.changedHint}
          </p>
        )}
        <Button
          type="submit"
          variant={lesson && !changed ? "outline" : "default"}
          className="w-fit"
          disabled={busy}
          aria-describedby={changed ? `${id}-changed` : undefined}
        >
          {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
          {busy ? t.studio.read.buildingBtn : changed ? t.studio.read.rebuildBtn : t.studio.read.buildBtn}
        </Button>
      </form>
      {busySince !== null && (
        <BusyStatus since={busySince} cancelLabel={t.studio.read.cancelBuild} onCancel={cancel} />
      )}
      {/* Outside the busy form, so the start and the end of a build are both announced. */}
      <p role="status" className={busy ? "sr-only" : "font-bold empty:sr-only"}>
        {status}
      </p>
      {warnings.length > 0 && (
        <ul className="grid gap-1 text-muted-foreground">
          {warnings.map((w) => (
            <li key={w}>{warningText(w)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
