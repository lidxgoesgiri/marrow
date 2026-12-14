"use client";

import { useId, useRef, useState } from "react";
import { FileUp, LoaderCircle } from "lucide-react";
import { ChoiceGroup } from "@/components/choice-group";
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

export function StepRead({
  lesson,
  onLesson,
}: {
  lesson: Lesson | null;
  onLesson: (lesson: Lesson) => void;
}) {
  const packs = bundledPacks();
  return (
    <div className="grid gap-8">
      <Tabs defaultValue={lesson?.source === "learner_notes" ? "notes" : "samples"}>
        <TabsList aria-label="Where the lesson comes from" className="w-full sm:w-fit">
          <TabsTrigger value="samples">Sample lessons</TabsTrigger>
          <TabsTrigger value="notes">Your own notes</TabsTrigger>
        </TabsList>
        <TabsContent value="samples" className="pt-4">
          <ChoiceGroup
            label="Choose a lesson"
            value={lesson?.source === "bundled" ? lesson.pack.id : ""}
            onChange={(id) => onLesson({ pack: findPack(id)!, source: "bundled" })}
            className="md:grid-cols-3"
            options={packs.map((p) => ({
              value: p.id,
              label: p.title,
              hint: `${p.subject} · ${p.reading_level}`,
            }))}
          />
        </TabsContent>
        <TabsContent value="notes" className="pt-4">
          <OwnNotes onLesson={onLesson} />
        </TabsContent>
      </Tabs>

      {lesson && <LessonText lesson={lesson} />}
    </div>
  );
}

function LessonText({ lesson }: { lesson: Lesson }) {
  const { pack } = lesson;
  return (
    <article
      aria-labelledby="lesson-title"
      className="grid gap-4 rounded-xl border bg-card p-5 sm:p-7"
    >
      <div>
        <p className="font-bold text-muted-foreground">
          {pack.subject}
          {lesson.source === "learner_notes" ? " · from your notes" : " · synthetic sample lesson"}
        </p>
        <h3 id="lesson-title" className="mt-1 text-2xl font-bold">
          {pack.title}
        </h3>
      </div>
      <p className="max-w-[65ch] text-lg">{pack.source_text}</p>
      <div>
        <h4 className="font-bold">Key ideas to remember</h4>
        <ul className="mt-2 grid list-disc gap-1 pl-6 marker:text-primary">
          {pack.concepts.map((c) => (
            <li key={c.id}>{c.label}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4">
        <SpeakButton id="lesson" text={`${pack.title}. ${pack.source_text}`} label="Read lesson aloud" />
        <FocusTimer />
      </div>
    </article>
  );
}

function OwnNotes({ onLesson }: { onLesson: (lesson: Lesson) => void }) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "title" | "notes"; text: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const titleRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  async function build() {
    if (!title.trim()) {
      setError({ field: "title", text: "Give the lesson a short title, for example “Photosynthesis”." });
      titleRef.current?.focus();
      return;
    }
    if (!notes.trim() && !file) {
      setError({ field: "notes", text: "Paste your notes, or choose a PDF or text file." });
      notesRef.current?.focus();
      return;
    }
    if (notes.trim() && file) {
      setError({ field: "notes", text: "Paste your notes or choose one file, not both." });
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
      const text = err instanceof ApiProblem || err instanceof Error ? (err as Error).message : "";
      setError({ field: "notes", text: text || "Marrow could not build a lesson from these notes." });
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
          Lesson title
        </label>
        <Input
          id={`${id}-title`}
          ref={titleRef}
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={error?.field === "title" || undefined}
          aria-describedby={error?.field === "title" ? `${id}-error` : undefined}
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor={`${id}-notes`} className="font-bold">
          Your notes
        </label>
        <p id={`${id}-notes-hint`} className="text-muted-foreground">
          Paste plain sentences. Marrow picks up to 5 key ideas to check.
        </p>
        <Textarea
          id={`${id}-notes`}
          ref={notesRef}
          rows={8}
          maxLength={20000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          aria-invalid={error?.field === "notes" || undefined}
          aria-describedby={`${id}-notes-hint${error?.field === "notes" ? ` ${id}-error` : ""}`}
        />
      </div>
      <div className="grid gap-2">
        <label
          htmlFor={`${id}-file`}
          className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-4 font-bold hover:bg-muted has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
        >
          <FileUp aria-hidden className="size-5" />
          {file ? `Chosen: ${file.name}` : "Or choose a PDF or text file"}
          <input
            id={`${id}-file`}
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <p className="text-sm text-muted-foreground">Up to 4 MB. Scanned PDFs without text cannot be read.</p>
      </div>
      {error && (
        <p id={`${id}-error`} className="font-bold text-penalty">
          {error.text}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={busy}>
        {busy && <LoaderCircle aria-hidden className="motion-safe:animate-spin" />}
        {busy ? "Building your lesson" : "Build my lesson"}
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
