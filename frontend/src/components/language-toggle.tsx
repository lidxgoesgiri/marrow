"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { motion } from "motion/react";
import { PillSwitch } from "@/components/motion-primitives";
import { useT } from "@/lib/i18n";
import { setPrefs, type Locale } from "@/lib/prefs";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Locale; label: string; ariaLabel: string }[] = [
  { value: "en", label: "EN", ariaLabel: "EN — English" },
  { value: "id", label: "ID", ariaLabel: "ID — Bahasa Indonesia" },
];

/** Compact accessible EN / ID pill switch. The globe gives a half turn on each change. */
export function LanguageToggle({ className }: { className?: string }) {
  const { lang, t } = useT();
  const [turns, setTurns] = useState(0);

  return (
    <div
      role="group"
      aria-label={t.nav.languageLabel}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full border border-input bg-secondary/80 p-0.5 dark:border-border-strong",
        className,
      )}
    >
      <motion.span
        aria-hidden
        initial={false}
        animate={{ rotate: turns * 180 }}
        transition={{ type: "spring", duration: 0.4, bounce: 0 }}
        className="mx-2 grid shrink-0 place-items-center text-muted-foreground"
      >
        <Globe className="size-4" />
      </motion.span>
      <PillSwitch
        options={OPTIONS}
        value={lang}
        onChange={(next) => {
          setTurns((n) => n + 1);
          setPrefs({ lang: next });
        }}
      />
    </div>
  );
}
