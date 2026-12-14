"use client";

import type { RefObject } from "react";
import { EyeOff } from "lucide-react";
import { PhotoRecall } from "@/components/studio/photo-recall";
import type { Lesson, Method } from "@/components/studio/types";
import { VoiceRecall } from "@/components/studio/voice-recall";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { personas } from "@/lib/engine";

export const MAX_RECALL = 3000;

export function wordCount(text: string) {
  return text.match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0;
}

export function StepRecall({
  lesson,
  text,
  onText,
  method,
  onMethod,
  hideSpelling,
  onHideSpelling,
  error,
  textRef,
}: {
  lesson: Lesson;
  text: string;
  onText: (text: string) => void;
  method: Method;
  onMethod: (method: Method) => void;
  hideSpelling: boolean;
  onHideSpelling: (on: boolean) => void;
  error: string | null;
  textRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const sample = personas().find((p) => p.study_pack_id === lesson.pack.id);
  const append = (phrase: string) =>
    onText((text.trim() ? `${text.trim()} ` : "") + phrase.slice(0, MAX_RECALL));

  return (
    <div className="grid gap-6">
      <p className="flex max-w-[65ch] items-start gap-3 rounded-lg bg-secondary p-4">
        <EyeOff aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
        <span>
          Notes are hidden. Share what you remember about <strong>{lesson.pack.title}</strong>.
          Spelling mistakes and messy handwriting will not lower your score.
        </span>
      </p>

      <Tabs value={method} onValueChange={(v) => onMethod(v as Method)}>
        <TabsList aria-label="How you will recall" className="w-full sm:w-fit">
          <TabsTrigger value="keyboard">Keyboard</TabsTrigger>
          <TabsTrigger value="paper_photo">Paper photo</TabsTrigger>
          <TabsTrigger value="voice">Voice</TabsTrigger>
        </TabsList>
        <TabsContent value="keyboard" className="pt-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
              <Switch checked={hideSpelling} onCheckedChange={onHideSpelling} />
              Hide red spellcheck lines
            </label>
            {sample && (
              <Button variant="outline" onClick={() => onText(sample.recall_text)}>
                Load a sample recall ({sample.name}, synthetic)
              </Button>
            )}
          </div>
        </TabsContent>
        <TabsContent value="paper_photo" className="pt-4">
          <PhotoRecall onTranscript={(t) => onText(t.slice(0, MAX_RECALL))} />
        </TabsContent>
        <TabsContent value="voice" className="pt-4">
          <VoiceRecall onPhrase={append} onUseKeyboard={() => onMethod("keyboard")} />
        </TabsContent>
      </Tabs>

      <div className="grid gap-2">
        <label htmlFor="recall-text" className="text-lg font-bold">
          Your recall
        </label>
        <p id="recall-hint" className="text-muted-foreground">
          Explain the ideas in your own words. Any language mix is fine.
        </p>
        <Textarea
          id="recall-text"
          ref={textRef}
          value={text}
          rows={8}
          maxLength={MAX_RECALL}
          spellCheck={!hideSpelling}
          onChange={(e) => onText(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`recall-hint recall-count${error ? " recall-error" : ""}`}
          className="ruled min-h-48 text-lg"
        />
        <p id="recall-count" className="tabular-nums text-sm text-muted-foreground">
          {wordCount(text)} words · {text.length.toLocaleString("en-US")} of 3,000 characters
        </p>
        {error && (
          <p id="recall-error" className="font-bold text-penalty">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
