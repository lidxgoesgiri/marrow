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
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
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

export async function readOnDevice(
  image: Blob,
  onProgress: (fraction: number) => void,
): Promise<PhotoReading> {
  const { createWorker } = await import("tesseract.js");
  const base = `${window.location.origin}/ocr`;
  const worker = await createWorker("eng", 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onProgress(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: data.text.trim(), confidence: data.confidence / 100, source: "device" };
  } finally {
    await worker.terminate();
  }
}

export function confidenceLabel(confidence: number): "High" | "Medium" | "Low" {
  if (confidence >= 0.8) return "High";
  if (confidence >= 0.55) return "Medium";
  return "Low";
}
