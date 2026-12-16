"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
  type UseScrollOptions,
} from "motion/react";

import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;
const TAGS = { div: motion.div, li: motion.li } as const;
export const SCRUB_SPRING = { stiffness: 180, damping: 30, mass: 0.25 } as const;

type ScrollOffset = NonNullable<UseScrollOptions["offset"]>;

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

/** Smooth spring-smoothed scroll progress for a section or element. */
export function useScrubProgress(
  target: RefObject<HTMLElement | null>,
  offset: ScrollOffset = ["start end", "center 65%"],
): MotionValue<number> {
  const { scrollYProgress } = useScroll({ target, offset });
  return useSpring(scrollYProgress, SCRUB_SPRING);
}

const never = () => () => {};

/**
 * The reduced-motion preference, but false while the page hydrates. The server cannot know
 * the preference, so anything that changes which elements render must wait for this.
 */
export function useReducedMotionHydrated(): boolean {
  const reduced = useReducedMotion();
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  return hydrated && Boolean(reduced);
}

/** Thin 3px top reading-progress bar driven directly by page scroll (GPU scaleX only). */
export function ScrollProgressBar() {
  const reduced = useReducedMotionHydrated();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, SCRUB_SPRING);
  if (reduced) return null;
  return (
    <motion.div
      aria-hidden
      style={{ scaleX }}
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] origin-left bg-primary"
    />
  );
}

/**
 * Scroll-scrubbed GPU transform container. Advances forward on scroll down and
 * rewinds smoothly on scroll up, without ever fading text opacity below 1.
 */
export function ScrubBlock({
  as = "div",
  progress,
  offset = ["start 95%", "center 65%"],
  range = [0, 1],
  fromY = 24,
  toY = 0,
  fromX = 0,
  toX = 0,
  fromScale = 1,
  toScale = 1,
  fromRotate = 0,
  toRotate = 0,
  className,
  children,
}: {
  as?: keyof typeof TAGS;
  /** Optional shared section scroll progress; falls back to tracking this element itself. */
  progress?: MotionValue<number>;
  offset?: ScrollOffset;
  range?: [number, number];
  fromY?: number;
  toY?: number;
  fromX?: number;
  toX?: number;
  fromScale?: number;
  toScale?: number;
  fromRotate?: number;
  toRotate?: number;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const localRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: localRef, offset });
  const localSmooth = useSpring(scrollYProgress, SCRUB_SPRING);
  const active = progress ?? localSmooth;

  const y = useTransform(active, range, [fromY, toY]);
  const x = useTransform(active, range, [fromX, toX]);
  const scale = useTransform(active, range, [fromScale, toScale]);
  const rotate = useTransform(active, range, [fromRotate, toRotate]);

  const Tag = TAGS[as];
  const style = reduced
    ? undefined
    : {
        ...(fromY !== toY ? { y } : {}),
        ...(fromX !== toX ? { x } : {}),
        ...(fromScale !== toScale ? { scale } : {}),
        ...(fromRotate !== toRotate ? { rotate } : {}),
      };

  return (
    <Tag
      ref={progress ? undefined : (localRef as RefObject<never>)}
      style={style}
      className={className}
    >
      {children}
    </Tag>
  );
}

/** Subtle internal image parallax scrubbed across the element's viewport pass. */
export function ScrubParallaxImage({
  distance = 8,
  className,
  children,
}: {
  distance?: number;
  className?: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const smooth = useSpring(scrollYProgress, SCRUB_SPRING);
  const y = useTransform(smooth, [0, 1], [-distance, distance]);

  return (
    <div ref={ref} className={cn("overflow-hidden", className)}>
      <motion.div style={reduced ? undefined : { y }} className="h-full w-full">
        {children}
      </motion.div>
    </div>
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
