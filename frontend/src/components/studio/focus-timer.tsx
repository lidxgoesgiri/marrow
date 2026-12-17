"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/lib/i18n";

const SECONDS = 120;

/** Optional, off by default: a quiet two-minute reading timer that never moves you on. */
export function FocusTimer() {
  const { t } = useT();
  const [on, setOn] = useState(false);
  const [left, setLeft] = useState(SECONDS);

  const up = left === 0;
  useEffect(() => {
    if (!on || up) return;
    const timer = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [on, up]);

  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 font-bold">
        <Switch
          checked={on}
          onCheckedChange={(v) => {
            setOn(v);
            setLeft(SECONDS);
          }}
        />
        {t.studio.read.timerLabel}
      </label>
      {on && (
        <p className="tabular-nums text-muted-foreground">
          <span role="timer">{`${mm}:${ss}`}</span>
          <span role="status" className="sr-only">
            {left === 0 ? t.studio.read.timerUpSr : ""}
          </span>
          {left === 0 && <span>{t.studio.read.timerUpVisible}</span>}
        </p>
      )}
    </div>
  );
}
