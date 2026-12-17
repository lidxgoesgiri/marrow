"use client";

// Photo reading. The server path (when the learner agrees) sends a re-encoded copy of the
// photo; the browser path runs Tesseract locally with self-hosted files in /ocr.
import { api } from "@/lib/api/client";

const MAX_EDGE = 2000;

/** Re-encode in memory: strips EXIF/GPS, applies orientation, keeps uploads small. */
export async function prepareImage(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  try {
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.88),
  );
}

export interface PhotoReading {
  text: string;
  confidence: number;
  source: "server" | "device";
}

export async function readOnServer(image: Blob): Promise<PhotoReading | null> {
  const result = await api.transcribe(image);
  if (result.fallback_to_browser_ocr || !result.text.trim()) return null;
  return { text: result.text, confidence: result.confidence, source: "server" };
}

const INK = 90;

/** Ink only: ruled lines and shadows go white. Dark pen on lined paper reads far better this way. */
async function inkOnly(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d")!;
  try {
    ctx.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const ink = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] < INK ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = ink;
  }
  ctx.putImageData(pixels, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/png"),
  );
}

/** Drops stray marks the recognizer makes from page edges; keeps note symbols like "+" and "->". */
export function tidyReading(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .split(/\s+/)
        .filter((word) => /[\p{L}\p{N}]/u.test(word) || /^[=+:]$|^[-—=]+>$|^→$/.test(word))
        .join(" "),
    )
    .filter(Boolean)
    .join("\n");
}

async function startReader(onRecognizing: (fraction: number) => void = () => {}) {
  const { createWorker } = await import("tesseract.js");
  const base = `${window.location.origin}/ocr`;
  return createWorker("eng", 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onRecognizing(m.progress);
    },
  });
}

let warming: Promise<unknown> | null = null;

/** Downloads the reader's files (about 7 MB) while online, so reading works offline later. */
export function warmReader(): Promise<unknown> {
  warming ??= startReader()
    .then((worker) => worker.terminate())
    .catch((err) => {
      warming = null;
      throw err;
    });
  return warming;
}

/** `signal` stops the reader when the learner leaves the photo step; the result never comes. */
export async function readOnDevice(
  image: Blob,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<PhotoReading> {
  let pass = 0;
  const worker = await startReader((fraction) => onProgress((pass + fraction) / 2));
  const stop = () => void worker.terminate();
  signal?.addEventListener("abort", stop);
  try {
    signal?.throwIfAborted();
    // Pencil and dim photos lose their writing when reduced to ink, so both versions are
    // read and the one the recognizer is surer about wins.
    const plain = (await worker.recognize(image)).data;
    pass = 1;
    const ink = (await worker.recognize(await inkOnly(image))).data;
    const best = ink.confidence > plain.confidence ? ink : plain;
    return { text: tidyReading(best.text), confidence: best.confidence / 100, source: "device" };
  } finally {
    signal?.removeEventListener("abort", stop);
    await worker.terminate();
  }
}

export function confidenceLabel(confidence: number): "High" | "Medium" | "Low" {
  if (confidence >= 0.8) return "High";
  if (confidence >= 0.55) return "Medium";
  return "Low";
}
