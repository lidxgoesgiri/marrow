"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const noop = () => () => {};

// ---------- Read aloud (speechSynthesis) ----------

let speakingId: string | null = null;
/** The reader whose last try found no voice to read with. */
let voicelessId: string | null = null;
const speakListeners = new Set<() => void>();
const notify = () => speakListeners.forEach((l) => l());

function setSpeaking(id: string | null, voiceless: string | null = null) {
  speakingId = id;
  voicelessId = voiceless;
  notify();
}

// A device without a voice for the language either reports one of these or never starts.
const NO_VOICE = new Set(["synthesis-unavailable", "language-unavailable", "voice-unavailable", "synthesis-failed"]);
const START_TIMEOUT_MS = 5000;

/** Short chunks: some engines stop reading long utterances after about 15 seconds. */
function chunks(text: string): string[] {
  const sentences = text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const out: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if ((buf + s).length > 220 && buf) {
      out.push(buf.trim());
      buf = "";
    }
    buf += s;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export function speak(id: string, text: string, lang = "en-US") {
  const synth = window.speechSynthesis;
  synth.cancel();
  const parts = chunks(text);
  setSpeaking(id);
  let started = false;
  const noStart = setTimeout(() => {
    if (started || speakingId !== id) return;
    synth.cancel();
    setSpeaking(null, id);
  }, START_TIMEOUT_MS);
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = lang;
    u.rate = 0.95;
    u.onstart = () => {
      started = true;
    };
    if (i === parts.length - 1) {
      u.onend = () => {
        clearTimeout(noStart);
        if (speakingId === id) setSpeaking(null);
      };
    }
    u.onerror = (e) => {
      clearTimeout(noStart);
      if (speakingId === id) setSpeaking(null, NO_VOICE.has(e.error) ? id : null);
    };
    synth.speak(u);
  });
}

export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  setSpeaking(null);
}

export function useSpeech(id: string) {
  const pathname = usePathname();
  const supported = useSyncExternalStore(
    noop,
    () => "speechSynthesis" in window,
    () => false,
  );
  const subscribe = useCallback((l: () => void) => {
    speakListeners.add(l);
    return () => speakListeners.delete(l);
  }, []);
  const active = useSyncExternalStore(subscribe, () => speakingId === id, () => false);
  const voiceless = useSyncExternalStore(subscribe, () => voicelessId === id, () => false);
  // What is read aloud belongs to the page: stop when the reader goes away or the route
  // changes under a reader that stays, like "Read this page aloud" in the header.
  useEffect(() => () => {
    if (speakingId === id) stopSpeaking();
  }, [id, pathname]);
  return { supported, speaking: active, voiceless };
}

// ---------- Dictation (Web Speech recognition) ----------

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type DictationError = "not-allowed" | "no-speech" | "network" | "other";

export function useDictationSupported() {
  return useSyncExternalStore(
    noop,
    () => recognitionCtor() !== null,
    () => false,
  );
}

/** Appends finished phrases through onFinal; shows the phrase in progress as `interim`. */
export function useDictation(onFinal: (text: string) => void) {
  const supported = useDictationSupported();
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<DictationError | null>(null);
  const rec = useRef<Recognition | null>(null);
  const finalRef = useRef(onFinal);
  useEffect(() => {
    finalRef.current = onFinal;
  });

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const start = useCallback((lang: string) => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let pending = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalRef.current(res[0].transcript.trim());
        else pending += res[0].transcript;
      }
      setInterim(pending);
    };
    r.onerror = (e) => {
      const known: DictationError[] = ["not-allowed", "no-speech", "network"];
      setError(known.includes(e.error as DictationError) ? (e.error as DictationError) : "other");
    };
    r.onend = () => {
      setListening(false);
      setInterim("");
      rec.current = null;
    };
    rec.current = r;
    setError(null);
    setListening(true);
    r.start();
  }, []);

  useEffect(() => () => rec.current?.stop(), []);

  return { supported, listening, interim, error, start, stop };
}
