"use client";

import { Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  const { supported, speaking } = useSpeech(id);
  if (!supported) return null;
  return (
    <Button
      variant="outline"
      onClick={() => (speaking ? stopSpeaking() : speak(id, text, lang))}
    >
      {speaking ? <Square aria-hidden /> : <Volume2 aria-hidden />}
      {speaking ? "Stop reading" : label}
    </Button>
  );
}
