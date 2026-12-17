"use client";

import { useId } from "react";
import { RadioGroup } from "radix-ui";
import { cn } from "@/lib/utils";

export interface Choice<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** A radio group drawn as large tappable cards; arrow keys move between options. */
export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div className="@container grid gap-2">
      <p id={id} className="font-bold">
        {label}
      </p>
      <RadioGroup.Root
        aria-labelledby={id}
        value={value}
        onValueChange={(v) => onChange(v as T)}
        className={cn("grid gap-2", className)}
      >
        {options.map((o) => (
          <RadioGroup.Item
            key={o.value}
            value={o.value}
            className="flex min-h-11 items-center gap-3 rounded-lg border border-input bg-card px-3 py-2 text-left transition-colors outline-none hover:bg-muted data-checked:border-primary data-checked:bg-muted data-checked:ring-1 data-checked:ring-primary data-checked:ring-inset"
          >
            <span
              aria-hidden
              className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-input in-data-checked:border-primary"
            >
              <RadioGroup.Indicator className="size-2.5 rounded-full bg-primary" />
            </span>
            <span className="leading-snug">
              {o.label}
              {o.hint && <span className="block text-sm text-muted-foreground">{o.hint}</span>}
            </span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  );
}
