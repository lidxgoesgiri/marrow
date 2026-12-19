"use client";

import { useState, type RefObject } from "react";
import Link from "next/link";
import { EyeOff } from "lucide-react";
import { PhotoRecall } from "@/components/studio/photo-recall";
import type { Lesson, Method } from "@/components/studio/types";
import { VoiceRecall } from "@/components/studio/voice-recall";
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { personas } from "@/lib/engine";
import { contentTokens, cpLen, tokenize } from "@/lib/engine/normalize";
import { unsureWords } from "@/lib/engine/semantic";
import { useT } from "@/lib/i18n";
import { useDictationSupported } from "@/lib/speech";

export const MAX_RECALL = 3000;

export function wordCount(text: string) {
  return text.match(/[\p{L}\p{N}]{2,}/gu)?.length ?? 0;
}

/** Words that carry meaning, counted the way the grader does: "the", "is" and "of" add none. */
export function meaningWords(text: string) {
  return contentTokens(tokenize(text)).filter((w) => cpLen(w.norm) >= 2).length;
}

/** Every word says "I don't remember", read the way the grader reads it: nothing to grade yet. */
export function onlyUnsure(text: string) {
  const tokens = tokenize(text);
  const unsure = unsureWords(tokens, text);
  return tokens.length > 0 && tokens.every((t) => unsure.has(t.start));
}

export function StepRecall({
  lesson,
  text,
  onText,
  method,
  onMethod,
  hideSpelling,
  onHideSpelling,
  tooShort,
  unsure,
  textRef,
  photoReading,
  onPhotoReading,
}: {
  lesson: Lesson;
  text: string;
  onText: (text: string) => void;
  method: Method;
  onMethod: (method: Method) => void;
  hideSpelling: boolean;
  onHideSpelling: (on: boolean) => void;
  /** The recall was too short to go on. */
  tooShort: boolean;
  /** The recall only says the learner does not remember. */
  unsure: boolean;
  textRef: RefObject<HTMLTextAreaElement | null>;
  photoReading: boolean;
  onPhotoReading: (reading: boolean) => void;
}) {
  const { t, formatNumber } = useT();
  const sample = personas().find((p) => p.study_pack_id === lesson.pack.id);
  const voiceSupported = useDictationSupported();
  const [confirmSample, setConfirmSample] = useState(false);
  const append = (phrase: string) =>
    onText(((text.trim() ? `${text.trim()} ` : "") + phrase).slice(0, MAX_RECALL));
  const hasText = text.trim().length > 0;
  // Each tab names a control it really has.
  const short = t.studio.recall.tooShort;
  const error = !tooShort
    ? null
    : unsure
      ? text.trim().endsWith("?") ? t.studio.recall.questionOnly : t.studio.recall.unsure
      : method === "paper_photo"
        ? short.photo
        : method === "voice"
          ? voiceSupported
            ? short.voice
            : short.voiceUnsupported
          : sample
            ? short.keyboardSample
            : short.keyboard;

  return (
    <div className="grid gap-6">
      <p className="flex max-w-[65ch] items-start gap-3 rounded-xl bg-secondary p-4">
        <EyeOff aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
        <span>
          {t.studio.recall.hiddenPrefix}
          <strong lang={lesson.source === "bundled" ? "en" : undefined}>{lesson.pack.title}</strong>
          {t.studio.recall.hiddenSuffix}
        </span>
      </p>

      <Tabs value={method} onValueChange={(v) => onMethod(v as Method)}>
        <TabsList aria-label={t.studio.recall.tabsAria} className="w-full sm:w-fit">
          <TabsTrigger value="keyboard">{t.studio.recall.tabKeyboard}</TabsTrigger>
          <TabsTrigger value="paper_photo">
            {/* The full name wraps to two lines on a narrow phone; screen readers keep it. */}
            <span className="max-[400px]:sr-only">{t.studio.recall.tabPhoto}</span>
            <span aria-hidden className="min-[400px]:hidden">
              {t.photoTabShort}
            </span>
          </TabsTrigger>
          <TabsTrigger value="voice">{t.studio.recall.tabVoice}</TabsTrigger>
        </TabsList>
        <TabsContent value="keyboard" forceMount className="pt-4 data-[state=inactive]:hidden">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
              <Switch checked={!hideSpelling} onCheckedChange={(on) => onHideSpelling(!on)} />
              {t.studio.recall.showSpelling}
            </label>
            {sample && (
              // Asks first only when the box holds other words; the dialog returns focus to this button.
              <AlertDialog open={confirmSample} onOpenChange={setConfirmSample}>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={(e) => {
                      if (hasText && text !== sample.recall_text) return;
                      e.preventDefault();
                      onText(sample.recall_text);
                    }}
                  >
                    {t.studio.recall.loadSample(sample.name)}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle className="text-lg font-bold">{t.studio.recall.replaceTitle}</AlertDialogTitle>
                    <AlertDialogDescription className="text-base text-muted-foreground">
                      {t.studio.recall.replaceBody(sample.name)}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t.studio.recall.replaceCancel}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={() => onText(sample.recall_text)}>
                      {t.studio.recall.replaceConfirm}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </TabsContent>
        <TabsContent value="paper_photo" forceMount className="pt-4 data-[state=inactive]:hidden">
          <PhotoRecall
            active={method === "paper_photo"}
            onTranscript={(tr) => onText(tr.slice(0, MAX_RECALL))}
            hasText={hasText}
            lesson={lesson}
            onReading={onPhotoReading}
          />
        </TabsContent>
        <TabsContent value="voice" forceMount className="pt-4 data-[state=inactive]:hidden">
          <VoiceRecall active={method === "voice"} onPhrase={append} onUseKeyboard={() => onMethod("keyboard")} />
        </TabsContent>
      </Tabs>

      <div className="grid gap-2">
        <label htmlFor="recall-text" className="text-lg font-bold">
          {t.studio.recall.textareaLabel}
        </label>
        <p id="recall-hint" className="text-muted-foreground">
          {lesson.source === "learner_notes" ? t.studio.recall.textareaHintNotes : t.studio.recall.textareaHint}
        </p>
        <Textarea
          id="recall-text"
          ref={textRef}
          value={text}
          rows={8}
          maxLength={MAX_RECALL}
          spellCheck={!hideSpelling}
          placeholder={t.studio.recall.textareaPlaceholder}
          onChange={(e) => onText(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`recall-hint recall-count${error ? " recall-error" : ""}`}
          aria-busy={photoReading || undefined}
          className="ruled min-h-48 text-lg"
        />
        <p id="recall-count" className="tabular-nums text-sm text-muted-foreground">
          {t.studio.recall.counter(wordCount(text), formatNumber(text.length), formatNumber(MAX_RECALL))}
        </p>
        <p className="max-w-[65ch] text-sm text-muted-foreground">
          {t.studio.recall.dataNote}{" "}
          <Link href="/privacy" className="font-bold text-link underline underline-offset-4">
            {t.privacyLink}
          </Link>
        </p>
        <p id="recall-error" role="alert" className="font-bold text-penalty empty:sr-only">
          {error}
        </p>
      </div>
    </div>
  );
}
