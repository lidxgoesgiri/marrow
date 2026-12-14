"use client";

import { useId, useState } from "react";
import { Keyboard, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDictation, type DictationError } from "@/lib/speech";

const LANGS = [
  { value: "en-US", label: "English" },
  { value: "id-ID", label: "Bahasa Indonesia" },
  { value: "es-ES", label: "Español" },
];

const ERRORS: Record<DictationError, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in the browser's site settings, or type instead.",
  "no-speech": "No speech was heard. Check the microphone and try again.",
  network: "The browser's speech service needs a connection. Type or use a photo while offline.",
  other: "Dictation stopped unexpectedly. Try again, or type instead.",
};

export function VoiceRecall({
  onPhrase,
  onUseKeyboard,
}: {
  onPhrase: (text: string) => void;
  onUseKeyboard: () => void;
}) {
  const id = useId();
  const [lang, setLang] = useState("en-US");
  const { supported, listening, interim, error, start, stop } = useDictation(onPhrase);

  if (!supported) {
    return (
      <div className="grid justify-items-start gap-3 rounded-lg border bg-card p-4">
        <p>Voice dictation is not supported in this browser. Switch to Keyboard or Paper photo.</p>
        <Button variant="outline" onClick={onUseKeyboard}>
          <Keyboard aria-hidden />
          Switch to Keyboard
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="max-w-[65ch] text-muted-foreground">
        Explain the lesson out loud. Each finished phrase is added to the recall box below, where
        you can fix it. Your browser&rsquo;s speech service does the listening, and some browsers,
        like Chrome, send the audio to their own servers.
      </p>
      <div className="grid w-fit gap-2">
        <label htmlFor={`${id}-lang`} className="font-bold">
          Language you will speak
        </label>
        <select
          id={`${id}-lang`}
          value={lang}
          disabled={listening}
          onChange={(e) => setLang(e.target.value)}
          className="min-h-11 rounded-lg border border-input bg-card px-3 text-base"
        >
          {LANGS.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <Button
        size="lg"
        variant={listening ? "outline" : "default"}
        className="w-fit"
        onClick={() => (listening ? stop() : start(lang))}
      >
        {listening ? <Square aria-hidden /> : <Mic aria-hidden />}
        {listening ? "Stop speaking" : "Start speaking"}
      </Button>
      <p role="status" className="font-bold">
        {listening ? "Listening…" : ""}
      </p>
      {interim && (
        <p aria-hidden className="max-w-[65ch] text-muted-foreground italic">
          {interim}
        </p>
      )}
      {error && <p className="font-bold text-penalty">{ERRORS[error]}</p>}
    </div>
  );
}
