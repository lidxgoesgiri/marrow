"use client";

import { Globe } from "lucide-react";
import { useT } from "@/lib/i18n";
import { setPrefs, type Locale } from "@/lib/prefs";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Locale; short: string; full: string }[] = [
  { value: "en", short: "EN", full: "English" },
  { value: "id", short: "ID", full: "Bahasa Indonesia" },
];

/** Compact accessible EN / ID language switcher with instant full-contrast active state. */
export function LanguageToggle({ className }: { className?: string }) {
  const { lang, t } = useT();

  return (
    <div
      role="group"
      aria-label={t.nav.languageLabel}
      className={cn(
        "inline-flex min-h-11 items-center gap-0.5 rounded-lg border border-input bg-card p-0.5 dark:border-border-strong",
        className,
      )}
    >
      <Globe aria-hidden className="mx-1.5 size-4 shrink-0 text-muted-foreground" />
      {OPTIONS.map((opt) => {
        const active = lang === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            aria-label={`${opt.short} — ${opt.full}`}
            onClick={() => setPrefs({ lang: opt.value })}
            className={cn(
              "inline-flex min-h-10 min-w-10 items-center justify-center rounded-md px-2.5 text-sm font-bold active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100",
              active
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )}
          >
            {opt.short}
          </button>
        );
      })}
    </div>
  );
}
