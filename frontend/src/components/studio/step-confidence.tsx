"use client";

import { Slider } from "@/components/ui/slider";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const QUICK = [25, 50, 75, 100];

export function StepConfidence({ jol, onJol }: { jol: number; onJol: (value: number) => void }) {
  const { t } = useT();
  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-baseline justify-between gap-4">
          <p id="jol-label" className="font-bold">
            {t.studio.confidence.label}
          </p>
          <p aria-hidden className="tabular-nums text-4xl font-extrabold text-primary">
            {jol}%
          </p>
        </div>
        <Slider
          value={[jol]}
          min={0}
          max={100}
          step={5}
          onValueChange={([v]) => onJol(v)}
          thumbProps={{ "aria-labelledby": "jol-label", "aria-valuetext": t.studio.confidence.valueText(jol) }}
          className="py-3"
        />
        <div className="grid gap-2">
          <p id="jol-quick" className="text-muted-foreground">
            {t.studio.confidence.quickPrompt}
          </p>
          <div role="group" aria-labelledby="jol-quick" className="grid grid-cols-4 gap-2">
            {QUICK.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={jol === v}
                onClick={() => onJol(v)}
                className={cn(
                  "tabular-nums min-h-12 rounded-lg border border-input font-bold transition-colors dark:border-border-strong",
                  jol === v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                )}
              >
                {v}%
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
