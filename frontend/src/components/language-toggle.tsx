"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

/**
 * Compact 1-button EN / ID flip toggle aligned to the exact 44px height of
 * ReadingComfort. Snaps immediately on load/hydration (zero flash), then flips
 * vertically with a subtle globe spin on each user click.
 */
export function LanguageToggle({ className }: { className?: string }) {
  const { lang } = usePrefs();
  const reduced = useReducedMotion();
  const [turns, setTurns] = useState(0);

  const isEn = lang === "en";
  const short = isEn ? "EN" : "ID";
  const next = isEn ? "id" : "en";
  const label = isEn
    ? "EN, switch language to Bahasa Indonesia"
    : "ID, ganti bahasa ke English";
  const hint = isEn ? "Switch to Bahasa Indonesia" : "Ganti bahasa ke English";
  const animate = turns > 0 && !reduced;

  return (
    <motion.button
      type="button"
      aria-label={label}
      title={hint}
      whileTap={reduced ? undefined : { scale: 0.96 }}
      onClick={() => {
        setTurns((n) => n + 1);
        setPrefs({ lang: next });
      }}
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-input bg-card px-3 text-sm font-bold text-foreground shadow-2xs transition-[background-color,border-color] duration-150 ease-out hover:border-border-strong hover:bg-accent dark:border-border-strong",
        className,
      )}
    >
      <motion.span
        aria-hidden
        initial={false}
        animate={{ rotate: animate ? turns * 180 : 0 }}
        transition={animate ? { type: "spring", duration: 0.4, bounce: 0 } : { duration: 0 }}
        className="grid shrink-0 place-items-center text-primary"
      >
        <Globe className="size-4" />
      </motion.span>
      <span className="relative inline-flex h-5 w-6 items-center justify-center overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={short}
            initial={animate ? { y: 12 } : false}
            animate={{ y: 0 }}
            exit={animate ? { y: -12 } : undefined}
            transition={animate ? { type: "spring", duration: 0.32, bounce: 0 } : { duration: 0 }}
            className="block leading-none tracking-wide"
          >
            {short}
          </motion.span>
        </AnimatePresence>
      </span>
    </motion.button>
  );
}
