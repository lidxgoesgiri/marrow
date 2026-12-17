"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Keyboard, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { useDictation } from "@/lib/speech";

const LANGS = [
  { value: "en-US", label: "English" },
  { value: "id-ID", label: "Bahasa Indonesia" },
  { value: "es-ES", label: "Español" },
];

export function VoiceRecall({
  active,
  onPhrase,
  onUseKeyboard,
}: {
  /** The voice tab is the one showing. */
  active: boolean;
  onPhrase: (text: string) => void;
  onUseKeyboard: () => void;
}) {
  const id = useId();
  const { t, lang: uiLang } = useT();
  const [chosenLang, setChosenLang] = useState<string | null>(null);
  const lang = chosenLang ?? (uiLang === "id" ? "id-ID" : "en-US");
  const { supported, listening, interim, error, start, stop } = useDictation(onPhrase);

  // Leaving the tab ends the dictation, so speech never lands in the box unseen.
  useEffect(() => {
    if (!active) stop();
  }, [active, stop]);

  if (!supported) {
    return (
      <div className="grid justify-items-start gap-3 rounded-xl border bg-card p-4">
        <p>{t.studio.voice.unsupported}</p>
        <Button type="button" variant="outline" onClick={onUseKeyboard}>
          <Keyboard aria-hidden />
          {t.studio.voice.switchKeyboard}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      <p className="max-w-[65ch] text-muted-foreground">
        {t.studio.voice.intro}{" "}
        <Link href="/privacy" className="font-bold text-link underline underline-offset-4">
          {t.privacyLink}
        </Link>
      </p>
      <div className="grid w-fit gap-2">
        <label htmlFor={`${id}-lang`} className="font-bold">
          {t.studio.voice.langLabel}
        </label>
        <select
          id={`${id}-lang`}
          value={lang}
          disabled={listening}
          onChange={(e) => setChosenLang(e.target.value)}
          className="min-h-11 rounded-lg border border-input bg-background px-3 text-base text-foreground dark:border-border-strong dark:bg-card"
        >
          {LANGS.map((l) => (
            <option key={l.value} value={l.value} className="bg-card text-foreground">
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="lg"
          variant={listening ? "destructive" : "outline"}
          className="w-fit"
          onClick={() => (listening ? stop() : start(lang))}
        >
          {listening ? <Square aria-hidden /> : <Mic aria-hidden />}
          {listening ? t.studio.voice.stop : t.studio.voice.start}
        </Button>
        <p role="status" className="flex items-center gap-2 font-bold">
          {listening && (
            <>
              <span aria-hidden className="size-2.5 rounded-full bg-penalty motion-safe:animate-pulse" />
              {t.studio.voice.listening}
            </>
          )}
        </p>
      </div>
      {interim && (
        <p className="max-w-[65ch] rounded-lg bg-secondary px-3 py-2 text-muted-foreground italic">
          {interim}
        </p>
      )}
      <p role="alert" className="font-bold text-penalty empty:sr-only">
        {error && t.studio.voice.errors[error]}
      </p>
    </div>
  );
}
