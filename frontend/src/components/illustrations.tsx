"use client";

import { motion, useTransform, type MotionValue } from "motion/react";
import { useReducedMotionHydrated } from "@/components/motion-primitives";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const LESSON_ART: Record<string, string> = {
  "biology-respiration": "/art/biology-respiration.webp",
  "physics-ohms-law": "/art/physics-ohms-law.webp",
  "civics-checks-balances": "/art/civics-checks-balances.webp",
};

const EDITORIAL_ART = {
  multimodal: "/art/recall-multimodal.webp",
  review: "/art/review-notebook.webp",
  offline: "/art/offline-study.webp",
  lens: "/art/fair-audit-lens.webp",
  calibration: "/art/confidence-calibration.webp",
} as const;

// Most art sits below the fold; a caller that shows it first on screen asks for "eager".
type Loading = "lazy" | "eager";

export function LessonIllustration({
  packId,
  decorative = false,
  loading = "lazy",
  className,
}: {
  packId: string;
  decorative?: boolean;
  loading?: Loading;
  className?: string;
}) {
  const { t } = useT();
  const src = LESSON_ART[packId];
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static export uses unoptimized local WebP cached by SW
    <img
      src={src}
      alt={decorative ? "" : t.artAlt[packId]}
      width={800}
      height={450}
      loading={loading}
      decoding="async"
      className={cn(
        "aspect-[16/9] w-full rounded-lg bg-background object-cover outline-1 -outline-offset-1 outline-black/10 dark:brightness-90 dark:contrast-110 dark:outline-white/15",
        className,
      )}
    />
  );
}

export function EditorialArt({
  kind,
  decorative = false,
  loading = "lazy",
  className,
}: {
  kind: keyof typeof EDITORIAL_ART;
  decorative?: boolean;
  loading?: Loading;
  className?: string;
}) {
  const { t } = useT();
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static export uses unoptimized local WebP cached by SW
    <img
      src={EDITORIAL_ART[kind]}
      alt={decorative ? "" : t.artAlt[kind]}
      width={800}
      height={450}
      loading={loading}
      decoding="async"
      className={cn(
        "aspect-[16/9] w-full rounded-xl bg-background object-cover outline-1 -outline-offset-1 outline-black/10 dark:brightness-90 dark:contrast-110 dark:outline-white/15",
        className,
      )}
    />
  );
}

const EASE = [0.22, 1, 0.36, 1] as const;

// The prerendered page carries the "rest" pose, so every reader must be moved to "shown":
// with reduced motion the same variants apply instantly instead of being skipped.
function stepVariants(reduced: boolean) {
  const at = (delay: number) => (reduced ? { duration: 0 } : { duration: 0.45, ease: EASE, delay });
  return {
    draw: {
      rest: { pathLength: 0 },
      shown: (i: number) => ({ pathLength: 1, transition: at(0.15 + i * 0.12) }),
    },
    drop: { rest: { y: -10 }, shown: { y: 0, transition: at(0.25) } },
    grow: {
      rest: { scaleY: 0.25 },
      shown: (i: number) => ({ scaleY: 1, transition: at(0.1 + i * 0.12) }),
    },
  };
}

function ScrubbedStepSpot({
  step,
  progress,
  range,
  className,
}: {
  step: 1 | 2 | 3 | 4;
  progress: MotionValue<number>;
  range: [number, number];
  className?: string;
}) {
  const [start, end] = range;
  const span = end - start;
  const p0 = useTransform(progress, [start, start + span * 0.55], [0, 1]);
  const p1 = useTransform(progress, [start + span * 0.2, start + span * 0.78], [0, 1]);
  const p2 = useTransform(progress, [start + span * 0.42, start + span * 0.92], [0, 1]);
  const p3 = useTransform(progress, [start + span * 0.58, end], [0, 1]);
  const dropY = useTransform(progress, [start + span * 0.25, end], [-10, 0]);
  const bar0 = useTransform(progress, [start, start + span * 0.55], [0.25, 1]);
  const bar1 = useTransform(progress, [start + span * 0.18, start + span * 0.74], [0.25, 1]);
  const bar2 = useTransform(progress, [start + span * 0.36, start + span * 0.9], [0.25, 1]);

  const cls = cn("h-16 w-auto shrink-0", className);

  if (step === 1) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <rect x="12" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <rect x="64" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <path d="M56 17C58.5 15.4 61.5 15.4 64 17M56 55C58.5 53.4 61.5 53.4 64 55" stroke="var(--foreground)" strokeWidth="2.2" strokeLinecap="round" />
        <motion.path style={{ pathLength: p0 }} d="M22 26H46M22 35H42M22 44H46" stroke="var(--muted-foreground)" strokeWidth="2.4" strokeLinecap="round" />
        <motion.path style={{ pathLength: p1 }} d="M74 26H98M74 35H92" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path style={{ y: dropY }} d="M85 12V28L90 24.4L95 28V12" fill="var(--primary)" />
      </svg>
    );
  }
  if (step === 2) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <rect x="14" y="14" width="92" height="44" rx="10" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <motion.path style={{ pathLength: p0 }} d="M26 29H56" stroke="var(--foreground)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path style={{ pathLength: p1 }} d="M26 39H72" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path style={{ pathLength: p2 }} d="M25 45C39 42.8 57 42.2 73 43.4" stroke="var(--rescued)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="89" cy="36" r="10.5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
        <motion.path style={{ pathLength: p3 }} d="M84.5 36L87.8 39.2L94 32.8" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (step === 3) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <path d="M24 54A36 36 0 0 1 96 54" stroke="var(--border)" strokeWidth="8" strokeLinecap="round" />
        <motion.path style={{ pathLength: p0 }} d="M24 54A36 36 0 0 1 82 25" stroke="var(--primary)" strokeWidth="8" strokeLinecap="round" />
        <motion.path style={{ pathLength: p2 }} d="M60 54L79 30" stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="60" cy="54" r="5.5" fill="var(--primary)" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
      <motion.rect style={{ originY: 1, scaleY: bar0 }} x="16" y="36" width="24" height="24" rx="5" fill="var(--penalty-surface)" stroke="var(--penalty)" strokeWidth="2.2" />
      <motion.rect style={{ originY: 1, scaleY: bar1 }} x="48" y="22" width="24" height="38" rx="5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
      <motion.rect style={{ originY: 1, scaleY: bar2 }} x="80" y="10" width="24" height="50" rx="5" fill="var(--primary)" />
      <motion.path style={{ pathLength: p3 }} d="M86 35L90.5 39.5L98.5 30.5" stroke="var(--primary-foreground)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function StaticStepSpot({ step, className }: { step: 1 | 2 | 3 | 4; className?: string }) {
  const cls = cn("h-16 w-auto shrink-0", className);
  if (step === 1) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <rect x="12" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <rect x="64" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <path d="M56 17C58.5 15.4 61.5 15.4 64 17M56 55C58.5 53.4 61.5 53.4 64 55" stroke="var(--foreground)" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M22 26H46M22 35H42M22 44H46" stroke="var(--muted-foreground)" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M74 26H98M74 35H92" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M85 12V28L90 24.4L95 28V12" fill="var(--primary)" />
      </svg>
    );
  }
  if (step === 2) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <rect x="14" y="14" width="92" height="44" rx="10" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <path d="M26 29H56" stroke="var(--foreground)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M26 39H72" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M25 45C39 42.8 57 42.2 73 43.4" stroke="var(--rescued)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="89" cy="36" r="10.5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
        <path d="M84.5 36L87.8 39.2L94 32.8" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (step === 3) {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
        <path d="M24 54A36 36 0 0 1 96 54" stroke="var(--border)" strokeWidth="8" strokeLinecap="round" />
        <path d="M24 54A36 36 0 0 1 82 25" stroke="var(--primary)" strokeWidth="8" strokeLinecap="round" />
        <path d="M60 54L79 30" stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="60" cy="54" r="5.5" fill="var(--primary)" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 120 72" fill="none" className={cls}>
      <rect x="16" y="36" width="24" height="24" rx="5" fill="var(--penalty-surface)" stroke="var(--penalty)" strokeWidth="2.2" />
      <rect x="48" y="22" width="24" height="38" rx="5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
      <rect x="80" y="10" width="24" height="50" rx="5" fill="var(--primary)" />
      <path d="M86 35L90.5 39.5L98.5 30.5" stroke="var(--primary-foreground)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Adaptive inline step spots that switch colors in High-Contrast mode.
 * When `progress` is passed, strokes & bars scrub directly with scroll position;
 * under prefers-reduced-motion they render complete immediately.
 */
export function StepSpot({
  step,
  progress,
  range = [0, 1],
  className,
}: {
  step: 1 | 2 | 3 | 4;
  progress?: MotionValue<number>;
  range?: [number, number];
  className?: string;
}) {
  const reduced = useReducedMotionHydrated();

  if (progress) {
    if (reduced) return <StaticStepSpot step={step} className={className} />;
    return <ScrubbedStepSpot step={step} progress={progress} range={range} className={className} />;
  }

  const svg = {
    "aria-hidden": true,
    viewBox: "0 0 120 72",
    fill: "none",
    className: cn("h-16 w-auto shrink-0", className),
    initial: "rest",
    whileInView: "shown",
    viewport: { once: true, amount: 0.6 },
  } as const;
  const { draw, drop, grow } = stepVariants(Boolean(reduced));
  if (step === 1) {
    return (
      <motion.svg {...svg}>
        <rect x="12" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <rect x="64" y="12" width="44" height="48" rx="6" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <path d="M56 17C58.5 15.4 61.5 15.4 64 17M56 55C58.5 53.4 61.5 53.4 64 55" stroke="var(--foreground)" strokeWidth="2.2" strokeLinecap="round" />
        <motion.path variants={draw} custom={0} d="M22 26H46M22 35H42M22 44H46" stroke="var(--muted-foreground)" strokeWidth="2.4" strokeLinecap="round" />
        <motion.path variants={draw} custom={1} d="M74 26H98M74 35H92" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path variants={drop} d="M85 12V28L90 24.4L95 28V12" fill="var(--primary)" />
      </motion.svg>
    );
  }
  if (step === 2) {
    return (
      <motion.svg {...svg}>
        <rect x="14" y="14" width="92" height="44" rx="10" fill="var(--card)" stroke="var(--foreground)" strokeWidth="2.2" />
        <motion.path variants={draw} custom={0} d="M26 29H56" stroke="var(--foreground)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path variants={draw} custom={1} d="M26 39H72" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" />
        <motion.path variants={draw} custom={2} d="M25 45C39 42.8 57 42.2 73 43.4" stroke="var(--rescued)" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="89" cy="36" r="10.5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
        <motion.path variants={draw} custom={3} d="M84.5 36L87.8 39.2L94 32.8" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </motion.svg>
    );
  }
  if (step === 3) {
    return (
      <motion.svg {...svg}>
        <path d="M24 54A36 36 0 0 1 96 54" stroke="var(--border)" strokeWidth="8" strokeLinecap="round" />
        <motion.path variants={draw} custom={0} d="M24 54A36 36 0 0 1 82 25" stroke="var(--primary)" strokeWidth="8" strokeLinecap="round" />
        <motion.path variants={draw} custom={2} d="M60 54L79 30" stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="60" cy="54" r="5.5" fill="var(--primary)" />
      </motion.svg>
    );
  }
  return (
    <motion.svg {...svg}>
      <motion.rect variants={grow} custom={0} style={{ originY: 1 }} x="16" y="36" width="24" height="24" rx="5" fill="var(--penalty-surface)" stroke="var(--penalty)" strokeWidth="2.2" />
      <motion.rect variants={grow} custom={1} style={{ originY: 1 }} x="48" y="22" width="24" height="38" rx="5" fill="var(--rescued-surface)" stroke="var(--primary)" strokeWidth="2.2" />
      <motion.rect variants={grow} custom={2} style={{ originY: 1 }} x="80" y="10" width="24" height="50" rx="5" fill="var(--primary)" />
      <motion.path variants={draw} custom={4} d="M86 35L90.5 39.5L98.5 30.5" stroke="var(--primary-foreground)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </motion.svg>
  );
}
