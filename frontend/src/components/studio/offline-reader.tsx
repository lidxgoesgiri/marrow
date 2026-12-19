"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CloudOff, Download, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useConnection } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { readerSaved, saveReader } from "@/lib/ocr";
import { cn } from "@/lib/utils";

type State = "checking" | "missing" | "saving" | "saved" | "failed";

/** Saves the device photo reader for offline use. Whether it is saved comes from the offline cache. */
export function OfflineReader({ active }: { active: boolean }) {
  const { t } = useT();
  const copy = t.studio.photo.offline;
  const online = useConnection() !== "offline";
  const [state, setState] = useState<State>("checking");
  const [percent, setPercent] = useState(0);
  const [announced, setAnnounced] = useState("");
  const saveButton = useRef<HTMLButtonElement>(null);
  const readyLine = useRef<HTMLParagraphElement>(null);
  const focusReady = useRef(false);

  // Nothing downloads until the learner asks: the 7 MB only come with Save or a photo read.
  useEffect(() => {
    if (!active) return;
    let current = true;
    void readerSaved().then((saved) => {
      if (!current) return;
      setState((now) => (saved ? "saved" : now === "saving" ? now : "missing"));
    });
    return () => {
      current = false;
    };
  }, [active]);

  // The Save button goes away once the reader is saved: the keyboard lands on what replaced it.
  useEffect(() => {
    if (state !== "saved" || !focusReady.current) return;
    focusReady.current = false;
    readyLine.current?.focus();
  }, [state]);

  async function save() {
    setState("saving");
    setAnnounced("");
    let shown = -1;
    try {
      await saveReader((fraction) => {
        const next = Math.round(fraction * 100);
        if (next === shown) return;
        shown = next;
        setPercent(next);
        setAnnounced(copy.progress(next));
      });
      if (!(await readerSaved())) throw new Error("not kept");
      focusReady.current = document.activeElement === saveButton.current;
      setAnnounced(focusReady.current ? "" : copy.readyAnnounced);
      setState("saved");
    } catch {
      setAnnounced(copy.failed);
      setState("failed");
    }
  }

  if (state === "checking") return null;
  const saving = state === "saving";
  return (
    <div className="grid justify-items-start gap-2 rounded-xl border bg-card p-4">
      {state === "saved" ? (
        <>
          <p ref={readyLine} tabIndex={-1} className="flex items-center gap-2 rounded-md font-bold text-rescued">
            <CheckCircle2 aria-hidden className="size-5 shrink-0" />
            {copy.ready}
          </p>
          <p className="text-sm text-muted-foreground">{copy.readyHint}</p>
        </>
      ) : online || saving ? (
        <>
          <Button
            ref={saveButton}
            type="button"
            variant="outline"
            aria-disabled={saving || undefined}
            onClick={saving ? undefined : () => void save()}
            className="aria-disabled:cursor-progress"
          >
            {saving ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <Download aria-hidden />}
            {saving ? copy.saving : copy.save}
          </Button>
          {saving && <Progress value={percent} aria-label={copy.progressAria} className="max-w-md" />}
          {state === "missing" && <p className="text-sm text-muted-foreground">{copy.saveHint}</p>}
        </>
      ) : (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <CloudOff aria-hidden className="mt-0.5 size-4 shrink-0" />
          {copy.notSaved}
        </p>
      )}
      <p
        role="status"
        className={cn(
          saving ? "tabular-nums text-sm" : state === "failed" && online ? "text-sm font-bold text-penalty" : "sr-only",
        )}
      >
        {announced}
      </p>
    </div>
  );
}
