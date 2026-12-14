"use client";

import { useEffect, useId, useState } from "react";
import { Camera, LoaderCircle, MonitorSmartphone, Send } from "lucide-react";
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
import { Progress } from "@/components/ui/progress";
import { ApiProblem } from "@/lib/api/client";
import { useConnection } from "@/lib/connection";
import { confidenceLabel, prepareImage, readOnDevice, readOnServer } from "@/lib/ocr";

type Phase = "idle" | "ready" | "reading" | "done" | "error";

/** Photo of a handwritten recall → editable text. Nothing leaves the device without consent. */
export function PhotoRecall({ onTranscript }: { onTranscript: (text: string) => void }) {
  const id = useId();
  const online = useConnection() !== "offline";
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function read(where: "server" | "device") {
    if (!file) return;
    setPhase("reading");
    setProgress(where === "device" ? 0 : null);
    setMessage(where === "device" ? "Reading your photo on this device." : "Reading your photo online.");
    try {
      const image = await prepareImage(file);
      let result = null;
      if (where === "server") {
        try {
          result = await readOnServer(image);
        } catch (err) {
          if (err instanceof ApiProblem) {
            setPhase("error");
            setMessage(err.detail);
            return;
          }
        }
        if (!result) {
          setProgress(0);
          setMessage("The online reader was not available, so Marrow is reading the photo on this device.");
        }
      }
      result ??= await readOnDevice(image, setProgress);
      if (!result.text) throw new Error("empty");
      onTranscript(result.text);
      const level = confidenceLabel(result.confidence);
      setPhase("done");
      setMessage(
        `Reading confidence: ${level} (${Math.round(result.confidence * 100)}%). ` +
          "The words are in the recall box below. Fix any word that was read wrong before you continue.",
      );
    } catch {
      setPhase("error");
      setMessage(
        "Marrow could not read words in this photo. Try a brighter, flatter photo, or type your recall instead.",
      );
    }
  }

  return (
    <div className="grid gap-4">
      <p className="max-w-[65ch] text-muted-foreground">
        Write what you remember on paper, then take or choose a photo of it. Marrow re-saves the
        photo inside this browser first, which removes location and camera details.
      </p>

      <label
        htmlFor={`${id}-photo`}
        className="inline-flex min-h-12 w-fit cursor-pointer items-center gap-2 rounded-lg border border-input bg-card px-5 font-bold hover:bg-muted has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
      >
        <Camera aria-hidden className="size-5" />
        {file ? "Choose a different photo" : "Take or choose a photo"}
        <input
          id={`${id}-photo`}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            setPreview(chosen ? URL.createObjectURL(chosen) : null);
            setPhase(chosen ? "ready" : "idle");
            setMessage("");
          }}
        />
      </label>

      {preview && (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL, never optimized
        <img
          src={preview}
          alt="The photo you chose"
          className="max-h-64 w-fit max-w-full rounded-lg border object-contain"
        />
      )}

      {file && phase !== "reading" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid content-start gap-2 rounded-lg border bg-card p-4">
            <Button onClick={() => setConfirmOpen(true)} disabled={!online}>
              <Send aria-hidden />
              Read it online
            </Button>
            <p className="text-sm text-muted-foreground">
              {online
                ? "Best with handwriting. Asks before sending the photo."
                : "Needs a connection. Use the option on this device instead."}
            </p>
          </div>
          <div className="grid content-start gap-2 rounded-lg border bg-card p-4">
            <Button variant="outline" onClick={() => read("device")}>
              <MonitorSmartphone aria-hidden />
              Read it on this device
            </Button>
            <p className="text-sm text-muted-foreground">
              Private and works offline. Less accurate with messy handwriting.
            </p>
          </div>
        </div>
      )}

      {phase === "reading" && (
        <div className="grid gap-2">
          <p className="flex items-center gap-2 font-bold">
            <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
            Reading your photo
          </p>
          {progress !== null && (
            <Progress value={Math.round(progress * 100)} aria-label="Photo reading progress" />
          )}
        </div>
      )}

      <p
        role="status"
        className={phase === "error" ? "font-bold text-penalty" : phase === "done" ? "font-bold" : "sr-only"}
      >
        {message}
      </p>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="max-w-lg sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold">Send this photo to be read online?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="grid gap-2 text-left text-base text-muted-foreground">
                <p>
                  The photo goes to the Marrow server and on to Google&rsquo;s Gemini service, which
                  turns handwriting into text. Marrow does not keep the photo.
                </p>
                <p>
                  Google&rsquo;s free service may use what it receives to improve its products. Use a
                  photo that does not show your name, face, or school.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => void read("device")}>Read on this device instead</AlertDialogCancel>
            <AlertDialogAction onClick={() => void read("server")}>Send photo</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
