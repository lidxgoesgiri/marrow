"use client";

import { useId, useRef, useState } from "react";
import { RadioGroup } from "radix-ui";
import { FileUp, LoaderCircle, Trash2 } from "lucide-react";
import { LessonIllustration } from "@/components/illustrations";
import { SpeakButton } from "@/components/speak-button";
import { FocusTimer } from "@/components/studio/focus-timer";
import type { Lesson } from "@/components/studio/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ApiProblem } from "@/lib/api/client";
import { bundledPacks, findPack } from "@/lib/engine";
import { buildLesson } from "@/lib/grading";
import { useT } from "@/lib/i18n";

// The server's limit for a notes file.
const MAX_NOTES_BYTES = 4 * 1024 * 1024;

export function StepRead({
  lesson,
  onLesson,
}: {
  lesson: Lesson | null;
  onLesson: (lesson: Lesson) => void;
}) {
  const { t, lang } = useT();
  const packs = bundledPacks();
  const groupId = useId();
  return (
    <div className="grid gap-8">
      <Tabs defaultValue={lesson?.source === "learner_notes" ? "notes" : "samples"}>
        <TabsList aria-label={t.studio.read.tabsAria} className="w-full sm:w-fit">
          <TabsTrigger value="samples">{t.studio.read.samplesTab}</TabsTrigger>
          <TabsTrigger value="notes">{t.studio.read.notesTab}</TabsTrigger>
        </TabsList>
        <TabsContent value="samples" forceMount className="pt-4 data-[state=inactive]:hidden">
          <div className="grid gap-3">
            <p id={groupId} className="font-bold">
              {t.studio.read.chooseLesson}
            </p>
            <RadioGroup.Root
              aria-labelledby={groupId}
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
                      </span>
                    </div>
                  </RadioGroup.Item>
                );
              })}
            </RadioGroup.Root>
          </div>
        </TabsContent>
        <TabsContent value="notes" forceMount className="pt-4 data-[state=inactive]:hidden">
          <OwnNotes onLesson={onLesson} hasLesson={lesson !== null} />
        </TabsContent>
      </Tabs>

      {lesson && <LessonText lesson={lesson} />}
    </div>
  );
}

function LessonText({ lesson }: { lesson: Lesson }) {
  const { t } = useT();
  const { pack } = lesson;
  const subject = t.subjects[pack.subject] ?? pack.subject;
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
  onLesson,
  hasLesson,
}: {
  onLesson: (lesson: Lesson) => void;
  hasLesson: boolean;
}) {
  const id = useId();
  const { t } = useT();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "title" | "notes"; text: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function clearFile() {
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    if (error?.field === "notes") setError(null);
  }

  async function build() {
    if (!title.trim()) {
      setError({ field: "title", text: t.studio.read.errTitle });
      titleRef.current?.focus();
      return;
    }
    if (!notes.trim() && !file) {
      setError({ field: "notes", text: t.studio.read.errEmptyNotes });
      notesRef.current?.focus();
      return;
    }
    if (notes.trim() && file) {
      setError({ field: "notes", text: t.studio.read.errBothNotesAndFile });
      notesRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { pack, warnings } = await buildLesson({
        title: title.trim(),
        rawText: notes.trim() || undefined,
        file: file ?? undefined,
      });
      setWarnings(warnings);
      onLesson({ pack, source: "learner_notes" });
    } catch (err) {
      // Known problems read in the learner's language; anything else shows the server's wording.
      const byCode: Record<string, string> = {
        payload_too_large: t.fileChecks.notesTooBig,
        unsupported_media_type: t.fileChecks.notesWrongType,
        pdf_needs_connection: t.studio.read.errPdfOffline,
      };
      const text =
        err instanceof ApiProblem ? (byCode[err.code] ?? err.message) : err instanceof Error ? err.message : "";
      setError({ field: "notes", text: text || t.studio.read.errBuild });
      notesRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="grid max-w-2xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void build();
      }}
    >
      <div className="grid gap-2">
        <label htmlFor={`${id}-title`} className="font-bold">
          {t.studio.read.titleLabel}
        </label>
        <Input
          id={`${id}-title`}
          ref={titleRef}
          value={title}
          maxLength={120}
          placeholder={t.studio.read.titlePlaceholder}
          onChange={(e) => {
            setTitle(e.target.value);
            if (error?.field === "title") setError(null);
          }}
          aria-invalid={error?.field === "title" || undefined}
          aria-describedby={error?.field === "title" ? `${id}-error` : undefined}
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor={`${id}-notes`} className="font-bold">
          {t.studio.read.notesLabel}
        </label>
        <p id={`${id}-notes-hint`} className="text-muted-foreground">
          {t.studio.read.notesHint}
        </p>
        <Textarea
          id={`${id}-notes`}
          ref={notesRef}
          rows={8}
          maxLength={20000}
          value={notes}
          placeholder={t.studio.read.notesPlaceholder}
          onChange={(e) => {
            setNotes(e.target.value);
            if (error?.field === "notes") setError(null);
          }}
          aria-invalid={error?.field === "notes" || undefined}
          aria-describedby={`${id}-notes-hint${error?.field === "notes" ? ` ${id}-error` : ""}`}
        />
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
        <p className="text-sm text-muted-foreground">{t.studio.read.fileHint}</p>
      </div>
      <p id={`${id}-error`} role="alert" className="font-bold text-penalty empty:sr-only">
        {error?.text}
      </p>
      <Button type="submit" variant={hasLesson ? "outline" : "default"} className="w-fit" disabled={busy}>
        {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
        {busy ? t.studio.read.buildingBtn : t.studio.read.buildBtn}
      </Button>
      {warnings.length > 0 && (
        <ul className="grid gap-1 text-muted-foreground">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
