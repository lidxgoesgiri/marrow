"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

const SLOW_AFTER_SECONDS = 10;

/** Settles like `promise`, or rejects as soon as `signal` aborts, so Cancel answers at once. */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** Time spent so far, a note when it runs long, and a way out. Mounted only while the work runs. */
export function BusyStatus({
  since,
  cancelLabel,
  onCancel,
}: {
  since: number;
  cancelLabel: string;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <div className="grid justify-items-start gap-2">
      {/* Not a live region: a screen reader would hear every second. */}
      <p className="tabular-nums text-muted-foreground">{t.studio.busy.elapsed(seconds)}</p>
      <p role="status" className="font-bold empty:sr-only">
        {seconds >= SLOW_AFTER_SECONDS ? t.studio.busy.slow : ""}
      </p>
      <Button type="button" variant="outline" onClick={onCancel}>
        <X aria-hidden />
        {cancelLabel}
      </Button>
    </div>
  );
}
