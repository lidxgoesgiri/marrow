"use client";

import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const QUICK = [25, 50, 75, 100];
const UNSURE = 50;

/** `jol` is null until the learner chooses: no number is offered first to lean on. */
export function StepConfidence({
  jol,
  onJol,
  error,
  thumbRef,
}: {
  jol: number | null;
  onJol: (value: number) => void;
  error: boolean;
  thumbRef: RefObject<HTMLSpanElement | null>;
}) {
  const { t } = useT();
  const unset = jol === null;
  return (
    <div className="grid max-w-2xl gap-6">
      <div className="grid gap-4 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <p id="jol-label" className="font-bold">
            {t.studio.confidence.label}
          </p>
          <p
            aria-hidden
            className={cn(
              "tabular-nums font-extrabold",
              unset ? "text-xl text-muted-foreground" : "text-4xl text-primary",
            )}
          >
            {unset ? t.studio.confidence.notChosen : `${jol}%`}
          </p>
        </div>
        <Slider
          value={[jol ?? UNSURE]}
          min={0}
          max={100}
          step={5}
          onValueChange={([v]) => onJol(v)}
          // A press on the resting thumb changes no value, yet it is a choice.
          onPointerDown={() => unset && onJol(UNSURE)}
          thumbProps={{
            ref: thumbRef,
            "aria-labelledby": "jol-label",
            "aria-valuetext": jol === null ? t.studio.confidence.notChosen : t.studio.confidence.valueText(jol),
            "aria-describedby": error ? "jol-error" : undefined,
            "aria-invalid": error || undefined,
          }}
          className={cn(
            "py-3",
            // Until a choice, the thumb is a dashed outline and the track shows no fill.
            unset &&
              "[&_[data-slot=slider-range]]:opacity-0 [&_[data-slot=slider-thumb]]:border-dashed [&_[data-slot=slider-thumb]]:border-muted-foreground",
          )}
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
          <Button type="button" variant="outline" className="w-full sm:w-fit" onClick={() => onJol(UNSURE)}>
            {t.studio.confidence.unsure}
          </Button>
        </div>
        <p id="jol-error" role="alert" className="font-bold text-penalty empty:sr-only">
          {error ? t.studio.confidence.errChoose : ""}
        </p>
      </div>
    </div>
  );
}
