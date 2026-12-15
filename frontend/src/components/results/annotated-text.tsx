"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { RoughNotation } from "react-rough-notation";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

const WORD = /([\p{L}\p{N}\p{M}|]+)/u;

export function fold(word: string) {
  return word.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** The learner's own text with every rescued word underlined by hand. Purely visual. */
export function AnnotatedText({
  text,
  rescued,
  className,
}: {
  text: string;
  rescued: string[];
  className?: string;
}) {
  const reduced = useReducedMotion();
  const { theme, text: textSize, font } = usePrefs();
  const ref = useRef<HTMLParagraphElement>(null);
  // Underlines are positioned when drawn; redraw them whenever the text reflows.
  const [layout, setLayout] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = `${el.clientWidth}x${el.clientHeight}`;
    const ro = new ResizeObserver(() => {
      const next = `${el.clientWidth}x${el.clientHeight}`;
      if (next !== size) {
        size = next;
        setLayout((n) => n + 1);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const marks = new Set(rescued.flatMap((t) => t.split(/\s+/)).map(fold));
  const color =
    typeof window === "undefined"
      ? undefined
      : getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();

  // `relative` anchors RoughNotation's absolutely-positioned SVGs to this paragraph
  // so underlines stay locked to their words whenever layout above changes height.
  return (
    <p ref={ref} className={cn("relative", className)}>
      {text.split(WORD).map((part, i) =>
        i % 2 === 1 && marks.has(fold(part)) ? (
          <RoughNotation
            key={`${theme}-${textSize}-${font}-${layout}-${i}`}
            type="underline"
            show
            color={color}
            strokeWidth={2}
            padding={1}
            iterations={1}
            animate={!reduced && layout === 0}
            animationDuration={500}
          >
            {part}
          </RoughNotation>
        ) : (
          part
        ),
      )}
    </p>
  );
}
