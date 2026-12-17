"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  FileImage,
  LoaderCircle,
  MonitorSmartphone,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { motion } from "motion/react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { BusyStatus, untilAborted } from "@/components/studio/busy-status";
import type { Lesson } from "@/components/studio/types";
import { ApiProblem } from "@/lib/api/client";
import { useConnection, useVisionProvider } from "@/lib/connection";
import { findPack, personas } from "@/lib/engine";
import { useT } from "@/lib/i18n";
import { confidenceLabel, prepareImage, readOnDevice, readOnServer, warmReader } from "@/lib/ocr";
import { cn } from "@/lib/utils";

type Phase = "idle" | "ready" | "reading" | "done" | "error";

const ACCEPTED = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
// The sample photo is Maya's handwritten recall of her lesson.
const SAMPLE_PACK = findPack(personas().find((p) => p.id === "maya")?.study_pack_id ?? "");

/** Photo of a handwritten recall -> editable text. Supports live camera capture, file upload, and a 1-click sample note. */
export function PhotoRecall({
  active,
  onTranscript,
  hasText = false,
  lesson,
  onReading,
}: {
  /** The photo tab is the one showing. */
  active: boolean;
  onTranscript: (text: string) => void;
  hasText?: boolean;
  /** The active lesson, to say whether the sample photo belongs to it. */
  lesson: Lesson;
  /** A photo is being read: the step waits for its words. */
  onReading: (reading: boolean) => void;
}) {
  const id = useId();
  const { t, formatNumber } = useT();
  const online = useConnection() !== "offline";
  const visionProvider = useVisionProvider();
  const serverOcrReady = online && visionProvider === "gemini";
  const sampleMismatch = SAMPLE_PACK !== undefined && SAMPLE_PACK.id !== lesson.pack.id;
  const sampleNote = sampleMismatch ? t.studio.photo.sampleMismatch : t.studio.photo.sampleFor;

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [readingSince, setReadingSince] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  // Live camera modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const readDeviceRef = useRef<HTMLButtonElement>(null);
  const reading = useRef<AbortController | null>(null);
  const refocusAfterCancel = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoTextRef = useRef(t.studio.photo);
  useEffect(() => {
    photoTextRef.current = t.studio.photo;
  }, [t.studio.photo]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  function openCamera() {
    setCameraError(null);
    setCameraReady(false);
    setCameraOpen(true);
  }

  function handleCameraOpenChange(open: boolean) {
    if (!open) {
      stopTracks();
      setCameraReady(false);
      setCameraError(null);
    }
    setCameraOpen(open);
  }

  function toggleFacingMode() {
    stopTracks();
    setCameraReady(false);
    setCameraError(null);
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }

  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;
    async function start() {
      const pText = photoTextRef.current;
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(pText.cameraUnsupported);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1600 }, height: { ideal: 1200 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCameraError(pText.cameraBlocked);
        } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
          setCameraError(pText.cameraNotFound);
        } else {
          setCameraError(pText.cameraOtherErr);
        }
      }
    }
    void start();
    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [cameraOpen, facingMode, stopTracks]);

  const acceptFile = useCallback(
    (chosen: File | null) => {
      if (!chosen) return;
      const problem = !ACCEPTED.has(chosen.type)
        ? t.studio.photo.errBadType
        : chosen.size > MAX_PHOTO_BYTES
          ? t.fileChecks.photoTooBig
          : null;
      if (problem) {
        setPhase("error");
        setMessage(problem);
        return;
      }
      // A new photo replaces the one being read: its words must not arrive later.
      reading.current?.abort();
      setFile(chosen);
      setPreview(URL.createObjectURL(chosen));
      setPhase("ready");
      setMessage("");
    },
    [t],
  );

  function clearPhoto() {
    setFile(null);
    setPreview(null);
    setPhase("idle");
    setProgress(null);
    setMessage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function captureFrame() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) {
      setCameraError(t.studio.photo.cameraCaptureErr);
      return;
    }
    const captured = new File([blob], "captured-note.jpg", { type: "image/jpeg" });
    handleCameraOpenChange(false);
    acceptFile(captured);
  }

  async function loadSamplePhoto() {
    setLoadingSample(true);
    setMessage("");
    try {
      const res = await fetch("/art/maya-sample-note.webp");
      if (!res.ok) throw new Error("fetch");
      const blob = await res.blob();
      acceptFile(new File([blob], "maya-sample-note.webp", { type: blob.type || "image/webp" }));
    } catch {
      setPhase("error");
      setMessage(t.studio.photo.errSample);
    } finally {
      setLoadingSample(false);
    }
  }

  // Only a learner who opens the photo tab downloads the reader, and only while online.
  useEffect(() => {
    if (active && navigator.onLine) warmReader().catch(() => {});
  }, [active]);

  // One reading at a time; Cancel or leaving the recall step aborts it, so a reading that
  // finishes later changes nothing.
  useEffect(() => () => reading.current?.abort(), []);

  // The step's Next button waits while a photo is read, also when the learner is on another tab.
  useEffect(() => {
    onReading(phase === "reading");
  }, [phase, onReading]);
  useEffect(() => () => onReading(false), [onReading]);

  async function read(where: "server" | "device") {
    if (!file) return;
    const controller = new AbortController();
    reading.current = controller;
    const { signal } = controller;
    setPhase("reading");
    setReadingSince(Date.now());
    setProgress(where === "device" ? 0 : null);
    setMessage(where === "device" ? t.studio.photo.readingDeviceMsg : t.studio.photo.readingOnlineMsg);
    try {
      const image = await prepareImage(file);
      let result = null;
      if (where === "server") {
        try {
          result = await untilAborted(readOnServer(image), signal);
        } catch (err) {
          if (signal.aborted) return;
          if (err instanceof ApiProblem) {
            setPhase("error");
            setMessage(err.detail);
            return;
          }
        }
        if (!result) {
          setProgress(0);
          setMessage(t.studio.photo.fallbackMsg);
        }
      }
      try {
        result ??= await readOnDevice(image, setProgress, signal);
      } catch (err) {
        if (signal.aborted) return;
        // Offline before the reader was ever downloaded: say so, the photo is not the problem.
        if (navigator.onLine) throw err;
        setPhase("error");
        setMessage(t.studio.photo.errReaderOffline);
        return;
      }
      if (signal.aborted) return;
      if (!result.text) throw new Error("empty");
      onTranscript(result.text);
      const rawLevel = confidenceLabel(result.confidence);
      const level = t.studio.photo.confidenceLevels[rawLevel];
      setPhase("done");
      setMessage(t.studio.photo.doneMsg(level, Math.round(result.confidence * 100)));
    } catch {
      if (signal.aborted) return;
      setPhase("error");
      setMessage(t.studio.photo.errUnreadable);
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }

  function cancelReading() {
    reading.current?.abort();
    reading.current = null;
    refocusAfterCancel.current = true;
    setPhase("ready");
    setProgress(null);
    setMessage(t.studio.photo.stoppedRead);
  }

  // The Cancel button goes away with the reading: the keyboard lands on the way to read again.
  useEffect(() => {
    if (phase !== "ready" || !refocusAfterCancel.current) return;
    refocusAfterCancel.current = false;
    readDeviceRef.current?.focus();
  }, [phase]);

  return (
    <div
      className="grid gap-4"
      onPaste={(e) => {
        const pasted = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
        if (pasted) {
          e.preventDefault();
          acceptFile(pasted);
        }
      }}
    >
      <p className="max-w-[65ch] text-muted-foreground">{t.studio.photo.intro}</p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          acceptFile(e.dataTransfer.files?.[0] ?? null);
        }}
        className={cn(
          "grid gap-4 rounded-xl border-2 border-dashed bg-card p-5 transition-colors",
          dragging ? "border-primary bg-muted" : "border-border-strong/50",
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor={`${id}-photo`}
            className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-lg border border-input bg-background px-4 font-bold transition-colors hover:bg-muted has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring dark:border-border-strong"
          >
            <Upload aria-hidden className="size-5" />
            {file ? t.studio.photo.uploadAnother : t.studio.photo.upload}
            <input
              ref={fileInputRef}
              id={`${id}-photo`}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => acceptFile(e.target.files?.[0] ?? null)}
            />
          </label>

          <Button type="button" variant="outline" onClick={openCamera}>
            <Camera aria-hidden />
            {t.studio.photo.take}
          </Button>

          {!file && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => void loadSamplePhoto()}
              disabled={loadingSample}
              aria-describedby={SAMPLE_PACK ? `${id}-sample` : undefined}
            >
              {loadingSample ? (
                <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
              ) : (
                <Sparkles aria-hidden />
              )}
              {loadingSample ? t.studio.photo.loadingSample : t.studio.photo.trySample}
            </Button>
          )}
        </div>

        {!file && SAMPLE_PACK && (
          <p
            id={`${id}-sample`}
            className={cn("text-sm", sampleMismatch ? "font-bold text-blindspot" : "text-muted-foreground")}
          >
            {sampleNote.before}
            <span lang="en">{SAMPLE_PACK.title}</span>
            {sampleNote.after}
          </p>
        )}

        {!file && <p className="text-sm text-muted-foreground">{t.studio.photo.dropHint}</p>}

        {preview && file && (
          <motion.div
            initial={{ scale: 0.98 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            className="grid gap-3 border-t pt-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, never optimized */}
            <img
              src={preview}
              alt={t.studio.photo.previewAlt}
              className="max-h-56 w-fit max-w-full rounded-lg bg-background object-contain outline-1 -outline-offset-1 outline-black/10 dark:outline-white/15"
            />
            <div className="grid content-start gap-2">
              <p className="flex items-center gap-2 font-bold break-all">
                <FileImage aria-hidden className="size-5 shrink-0 text-primary" />
                <span>{file.name}</span>
              </p>
              <p className="tabular-nums text-sm text-muted-foreground">
                {`${formatNumber(Math.max(1, Math.round(file.size / 1024)))} KB`}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-fit text-destructive hover:text-destructive"
                onClick={clearPhoto}
                disabled={phase === "reading"}
              >
                <Trash2 aria-hidden />
                {t.studio.photo.removePhoto}
              </Button>
            </div>
          </motion.div>
        )}
      </div>

      {file && phase !== "reading" && (
        <div className={cn("grid gap-3", serverOcrReady && "sm:grid-cols-2")}>
          {serverOcrReady && (
            <div className="grid content-start gap-2 rounded-xl border bg-card p-4">
              <Button type="button" variant={hasText ? "outline" : "default"} onClick={() => setConfirmOpen(true)}>
                <Send aria-hidden />
                {t.studio.photo.readOnline}
              </Button>
              <p className="text-sm text-muted-foreground">{t.studio.photo.readOnlineHint}</p>
            </div>
          )}
          <div className="grid content-start gap-2 rounded-xl border bg-card p-4">
            <Button
              ref={readDeviceRef}
              type="button"
              variant={serverOcrReady || hasText ? "outline" : "default"}
              onClick={() => void read("device")}
            >
              <MonitorSmartphone aria-hidden />
              {t.studio.photo.readDevice}
            </Button>
            <p className="text-sm text-muted-foreground">
              {serverOcrReady ? t.studio.photo.readDeviceHintBoth : t.studio.photo.readDeviceHintOnly}
            </p>
          </div>
        </div>
      )}

      {phase === "reading" && (
        <div className="grid gap-3 rounded-xl border bg-card p-4">
          <p className="flex items-center gap-2 font-bold">
            <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
            {t.studio.photo.reading}
          </p>
          {progress !== null && (
            <Progress value={Math.round(progress * 100)} aria-label={t.studio.photo.progressAria} />
          )}
          {readingSince !== null && (
            <BusyStatus since={readingSince} cancelLabel={t.studio.photo.cancelRead} onCancel={cancelReading} />
          )}
        </div>
      )}

      <p
        role="status"
        className={
          phase === "error" ? "font-bold text-penalty" : phase === "reading" ? "sr-only" : "font-bold empty:sr-only"
        }
      >
        {message}
      </p>

      {/* Live camera viewfinder dialog */}
      <Dialog open={cameraOpen} onOpenChange={handleCameraOpenChange}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{t.studio.photo.cameraTitle}</DialogTitle>
            <DialogDescription className="text-base">{t.studio.photo.cameraDesc}</DialogDescription>
          </DialogHeader>

          <p
            role="alert"
            className="rounded-lg border border-penalty/30 bg-penalty-surface p-4 font-bold text-penalty empty:sr-only"
          >
            {cameraError}
          </p>
          {!cameraError && (
            <div className="relative overflow-hidden rounded-xl border bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                aria-label={t.studio.photo.cameraPreviewAria}
                className="aspect-[4/3] w-full object-cover"
              />
              {!cameraReady && (
                <div className="absolute inset-0 grid place-items-center bg-black/70 text-white">
                  <p className="flex items-center gap-2 font-bold">
                    <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
                    {t.studio.photo.cameraStarting}
                  </p>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            {!cameraError && (
              <Button
                type="button"
                variant="outline"
                onClick={toggleFacingMode}
                disabled={!cameraReady}
              >
                <RefreshCw aria-hidden />
                {t.studio.photo.cameraSwitch}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => handleCameraOpenChange(false)}>
              {t.studio.photo.cameraCancel}
            </Button>
            {!cameraError && (
              <Button type="button" onClick={() => void captureFrame()} disabled={!cameraReady}>
                <Camera aria-hidden />
                {t.studio.photo.cameraCapture}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Explicit consent dialog for optional online OCR — Cancel only closes without running OCR */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="max-w-lg sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold">{t.studio.photo.consentTitle}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="grid gap-2 text-left text-base text-muted-foreground">
                <p>{t.studio.photo.consentP1}</p>
                <p>
                  {t.studio.photo.consentP2}{" "}
                  <Link href="/privacy" className="font-bold text-link underline underline-offset-4">
                    {t.privacyLink}
                  </Link>
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.studio.photo.consentCancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void read("server")}>{t.studio.photo.consentSend}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
