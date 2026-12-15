"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";

import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;
const TAGS = { div: motion.div, li: motion.li } as const;

/**
 * Settles its children into place once they scroll into view. Transform only:
 * text keeps full opacity and contrast on every frame, and MotionConfig
 * (reducedMotion="user") turns the movement off for people who ask for less motion.
 */
export function Reveal({
  as = "div",
  delay = 0,
  y = 18,
  scale = true,
  className,
  children,
}: {
  as?: keyof typeof TAGS;
  delay?: number;
  y?: number;
  /** Leave off around hand-drawn underlines, which are measured at their final size. */
  scale?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Tag = TAGS[as];
  return (
    <Tag
      initial={{ y, scale: scale ? 0.985 : 1 }}
      whileInView={{ y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.38, ease: EASE, delay }}
      className={className}
    >
      {children}
    </Tag>
  );
}

/** A whole number that rolls to its new value instead of snapping. Starts at the value, so nothing counts up on load. */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const reduced = useReducedMotion();
  // Critically damped (damping ≈ 2·√stiffness): settles in about 0.4s with no overshoot.
  const spring = useSpring(value, { stiffness: 170, damping: 26 });
  const shown = useTransform(spring, (v) => Math.round(v));

  useEffect(() => {
    if (reduced) spring.jump(value);
    else spring.set(value);
  }, [value, reduced, spring]);

  return <motion.span className={className}>{shown}</motion.span>;
}

const CELL = "inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-sm font-bold";

/**
 * Segmented pill switch of pressed-state buttons. The filled pill is a clipped copy of the
 * labels in the active colors, so the letters under it are full contrast on every frame of
 * the glide. It only glides after a click here; a value restored on page load snaps into place.
 */
export function PillSwitch<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: readonly { value: T; label: string; ariaLabel?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [clicked, setClicked] = useState(false);
  const count = options.length;
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const clip = `inset(0% ${((count - 1 - index) * 100) / count}% 0% ${(index * 100) / count}% round 999px)`;
  const columns = { gridTemplateColumns: `repeat(${count}, 1fr)` };

  return (
    <div className={cn("relative inline-grid rounded-full", className)} style={columns}>
      {options.map((opt) => (
        <motion.button
          key={opt.value}
          type="button"
          aria-pressed={opt.value === value}
          aria-label={opt.ariaLabel}
          whileTap={{ scale: 0.96 }}
          onClick={() => {
            if (opt.value === value) return;
            setClicked(true);
            onChange(opt.value);
          }}
          className={cn(CELL, "rounded-full text-muted-foreground hover:text-foreground")}
        >
          {opt.label}
        </motion.button>
      ))}
      <motion.div
        aria-hidden
        initial={false}
        animate={{ clipPath: clip }}
        transition={clicked && !reduced ? { type: "spring", duration: 0.4, bounce: 0 } : { duration: 0 }}
        className="pointer-events-none absolute inset-0 grid bg-primary text-primary-foreground forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]"
        style={columns}
      >
        {options.map((opt) => (
          <span key={opt.value} className={CELL}>
            {opt.label}
          </span>
        ))}
      </motion.div>
    </div>
  );
}
