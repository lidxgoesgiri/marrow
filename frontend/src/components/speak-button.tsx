"use client";

import { Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { speak, stopSpeaking, useSpeech } from "@/lib/speech";

/** Reads text aloud with the browser's own voice. Hidden where the browser has none. */
export function SpeakButton({
  id,
  text,
  label,
  lang,
}: {
  id: string;
  text: string;
  label: string;
  lang?: string;
}) {
  const { t, ttsLang } = useT();
  const { supported, speaking, voiceless } = useSpeech(id);
  if (!supported) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant="outline"
        onClick={() => (speaking ? stopSpeaking() : speak(id, text, lang ?? ttsLang))}
      >
        {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
        {speaking ? t.comfort.stopReading : label}
      </Button>
      {/* The button's new name already tells a screen reader; this shows the same to the eye. */}
      {speaking && (
        <span className="flex items-center gap-2 text-sm font-bold">
          <span aria-hidden className="size-2.5 rounded-full bg-primary motion-safe:animate-pulse" />
          {t.studio.speak.playing}
        </span>
      )}
      <p role="status" className="text-sm font-bold text-penalty empty:sr-only">
        {voiceless ? t.studio.speak.noVoice : ""}
      </p>
    </div>
  );
}
