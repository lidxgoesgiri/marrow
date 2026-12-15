"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowRight, Camera, FileCheck2, KeyRound, Scale, WifiOff } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { FairnessWidget } from "@/components/fairness-widget";
import { EditorialArt, LessonIllustration, StepSpot } from "@/components/illustrations";
import {
  ScrollProgressBar,
  ScrubBlock,
  ScrubParallaxImage,
  useScrubProgress,
} from "@/components/motion-primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { auditRecall, findPack, personas } from "@/lib/engine";
import benchmark from "@/lib/evidence/benchmark.json";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const PROOF_ICON = {
  offline: WifiOff,
  privacy: KeyRound,
  channels: Camera,
  honest: Scale,
} as const;

// Graded once on this device with the same engine as the studio, so every number on the page is real.
const REPORTS = Object.fromEntries(
  personas().map((p) => [
    p.id,
    auditRecall(findPack(p.study_pack_id)!, p.recall_text, p.channel, p.jol_confidence),
  ]),
);

const STEP_RANGES: [number, number][] = [
  [0.04, 0.34],
  [0.24, 0.54],
  [0.44, 0.74],
  [0.64, 0.94],
];

const CARD =
  "group flex h-full flex-col overflow-hidden rounded-2xl border bg-card transition-[translate,border-color,box-shadow] duration-200 ease-out hover:border-border-strong hover:shadow-md motion-safe:hover:-translate-y-1";
const ZOOM = "transition-[scale] duration-300 ease-out motion-safe:group-hover:scale-[1.03]";

export function HomeView() {
  const { t } = useT();
  const reduced = useReducedMotion();

  const heroRef = useRef<HTMLElement>(null);
  const showcaseRef = useRef<HTMLElement>(null);
  const personasRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const bentoRef = useRef<HTMLElement>(null);
  const closingRef = useRef<HTMLElement>(null);

  const heroProgress = useScrubProgress(heroRef, ["start start", "end start"]);
  const showcaseProgress = useScrubProgress(showcaseRef, ["start 92%", "center 60%"]);
  const personasProgress = useScrubProgress(personasRef, ["start 92%", "center 62%"]);
  const stepsProgress = useScrubProgress(stepsRef, ["start 92%", "center 52%"]);
  const bentoProgress = useScrubProgress(bentoRef, ["start 92%", "center 58%"]);
  const closingProgress = useScrubProgress(closingRef, ["start 96%", "end end"]);

  const trust = [
    { value: `${benchmark.summary.passed}/${benchmark.summary.cases}`, label: t.home.trust.benchmark },
    t.home.trust.login,
    t.home.trust.offline,
  ];
  const bento = [
    { kind: "multimodal", caption: t.home.artCaption },
    { kind: "offline", caption: t.home.bento.offline },
    { kind: "review", caption: t.home.bento.review },
    { kind: "calibration", caption: t.home.bento.calibration },
  ] as const;

  // The sample photo spells "Oxygen"; the scan fix belongs to the typed transcript only.
  const showcaseTokens = REPORTS.maya.rescued_tokens.filter((tok) => tok.rescue_reason !== "ocr_noise_fix").slice(0, 4);

  return (
    <>
      <ScrollProgressBar />

      <section ref={heroRef} className="paper-dots overflow-x-clip">
        <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:pt-14">
          <ScrubBlock progress={heroProgress} fromY={0} toY={-10} className="max-w-xl lg:pt-6">
            <h1 className="text-[clamp(1.75rem,8vw,2.25rem)] font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
              {t.home.h1}
            </h1>
            <p className="mt-5 text-lg text-muted-foreground sm:text-xl">{t.home.lead}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="group">
                <Link href="/studio">
                  {t.home.startCta}
                  <ArrowRight
                    aria-hidden
                    className="transition-[translate] duration-150 ease-out motion-safe:group-hover:translate-x-1"
                  />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/studio?persona=maya">{t.home.mayaCta}</Link>
              </Button>
            </div>
            <ul className="mt-10 grid gap-3 sm:grid-cols-3">
              {trust.map((item) => (
                <li
                  key={item.label}
                  className="flex items-baseline gap-3 rounded-xl border bg-card px-4 py-3 sm:block"
                >
                  <span className="tabular-nums text-2xl font-extrabold text-primary">{item.value}</span>
                  <span className="block text-sm leading-snug text-muted-foreground sm:mt-0.5">
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </ScrubBlock>
          <ScrubBlock progress={heroProgress} fromY={0} toY={-22}>
            <FairnessWidget />
          </ScrubBlock>
        </div>
      </section>

      <section ref={showcaseRef} aria-labelledby="showcase" className="overflow-x-clip border-t bg-secondary/45">
        <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <ScrubBlock
            progress={showcaseProgress}
            range={[0, 0.92]}
            fromY={28}
            toY={0}
            fromScale={0.96}
            toScale={1}
            fromRotate={-2.2}
            toRotate={0}
          >
            <figure className="rounded-2xl border bg-card p-3.5 shadow-sm transition-[box-shadow] duration-200 hover:shadow-md">
              {/* eslint-disable-next-line @next/next/no-img-element -- static export uses unoptimized local WebP cached by SW */}
              <img
                src="/art/maya-sample-note.webp"
                alt={t.home.showcase.photoAlt}
                width={1200}
                height={900}
                decoding="async"
                className="aspect-[4/3] w-full rounded-xl object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/15"
              />
              <figcaption className="mt-3.5 grid gap-2.5 border-t px-0.5 pt-3 text-sm text-muted-foreground">
                <span>{t.home.showcase.photoCaption}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {t.home.showcase.badges.map((badge) => (
                    <Badge key={badge} variant="outline" className="border-border-strong">
                      {badge}
                    </Badge>
                  ))}
                </div>
              </figcaption>
            </figure>
          </ScrubBlock>

          <div className="grid gap-6">
            <ScrubBlock progress={showcaseProgress} range={[0.04, 0.84]} fromY={20} toY={0}>
              <h2 id="showcase" className="text-2xl font-extrabold sm:text-3xl">
                {t.home.showcase.title}
              </h2>
              <p className="mt-3 max-w-[60ch] text-lg text-muted-foreground">{t.home.showcase.lead}</p>
            </ScrubBlock>

            <ScrubBlock progress={showcaseProgress} range={[0.1, 0.9]} fromY={22} toY={0}>
              <h3 className="font-bold">{t.home.showcase.readTitle}</h3>
              <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {showcaseTokens.map((tok) => (
                  <li
                    key={`${tok.learner_token}-${tok.key_term}`}
                    className="rounded-xl border bg-card px-3.5 py-2.5"
                  >
                    <p className="flex flex-wrap items-center gap-1.5 font-bold">
                      <span>{tok.learner_token}</span>
                      <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="sr-only">{t.rescue.readAsSr} </span>
                      <span className="text-rescued">{tok.matched_term}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{t.labels.reason[tok.rescue_reason]}</p>
                  </li>
                ))}
              </ul>
            </ScrubBlock>

            <ScrubBlock progress={showcaseProgress} range={[0.18, 0.96]} fromY={22} toY={0} className="grid gap-5">
              <div className="flex gap-4 rounded-xl border bg-card p-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                  <FileCheck2 aria-hidden className="size-5" />
                </span>
                <div>
                  <h3 className="font-bold">{t.home.showcase.proofTitle}</h3>
                  <p className="mt-0.5 text-muted-foreground">{t.home.showcase.proofBody}</p>
                </div>
              </div>
              <Button asChild className="group w-fit">
                <Link href="/studio?persona=maya">
                  {t.home.showcase.cta}
                  <ArrowRight
                    aria-hidden
                    className="transition-[translate] duration-150 ease-out motion-safe:group-hover:translate-x-1"
                  />
                </Link>
              </Button>
            </ScrubBlock>
          </div>
        </div>
      </section>

      <section ref={personasRef} aria-labelledby="personas" className="overflow-x-clip border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="personas" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.personasTitle}
          </h2>
          <p className="mt-2 max-w-[65ch] text-muted-foreground">{t.home.personasLead}</p>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {personas().map((p, i) => {
              const pack = findPack(p.study_pack_id);
              const meta = t.personas[p.id];
              const subject = pack ? (t.subjects[pack.subject] ?? pack.subject) : "";
              const rigid = REPORTS[p.id].rigid_baseline.score;
              const meaning = REPORTS[p.id].meaning_score;
              return (
                <ScrubBlock
                  as="li"
                  key={p.id}
                  progress={personasProgress}
                  range={[i * 0.08, Math.min(1, 0.78 + i * 0.1)]}
                  fromY={i === 1 ? 36 : 22}
                  toY={0}
                  fromScale={0.975}
                  toScale={1}
                >
                  <div className={CARD}>
                    <div className="border-b bg-background p-3">
                      <ScrubParallaxImage distance={7} className="rounded-lg">
                        <LessonIllustration
                          packId={p.study_pack_id}
                          decorative
                          className={`scale-[1.06] ${ZOOM}`}
                        />
                      </ScrubParallaxImage>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-xl font-bold">{p.name}</h3>
                        <Badge variant="outline" className="border-border-strong">
                          {t.home.syntheticBadge}
                        </Badge>
                      </div>
                      <p className="mt-1 font-bold text-muted-foreground">{meta?.profile ?? p.profile}</p>
                      <p
                        className={cn(
                          "mt-3 w-fit rounded-full px-3 py-1 text-sm font-bold tabular-nums",
                          meaning > rigid ? "bg-rescued-surface text-rescued" : "bg-blindspot-surface text-blindspot",
                        )}
                      >
                        {meaning > rigid
                          ? t.home.strictVsMarrow(rigid, meaning)
                          : t.home.sureVsScore(p.jol_confidence, meaning)}
                      </p>
                      <p className="mt-3 flex-1">{meta?.story ?? p.story}</p>
                      <dl className="mt-4 grid gap-1 border-t pt-3 text-sm">
                        <div className="flex gap-2">
                          <dt className="shrink-0 whitespace-nowrap text-muted-foreground">{t.home.lessonLabel}</dt>
                          <dd className="font-bold">{subject}</dd>
                        </div>
                        <div className="flex gap-2">
                          <dt className="shrink-0 whitespace-nowrap text-muted-foreground">{t.home.recallLabel}</dt>
                          <dd className="font-bold">{t.labels.channel[p.channel]}</dd>
                        </div>
                      </dl>
                      <Button asChild variant="outline" className="mt-4 w-full">
                        <Link href={`/studio?persona=${p.id}`}>{t.home.openSession(p.name)}</Link>
                      </Button>
                    </div>
                  </div>
                </ScrubBlock>
              );
            })}
          </ul>
        </div>
      </section>

      <section ref={stepsRef} aria-labelledby="steps" className="overflow-x-clip border-t bg-secondary/45">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="steps" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.stepsTitle}
          </h2>
          <div className="relative mt-8">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-10 top-14 hidden h-0.5 overflow-hidden rounded-full bg-border lg:block"
            >
              <motion.div
                style={reduced ? undefined : { scaleX: stepsProgress }}
                className="h-full origin-left bg-primary"
              />
            </div>
            <ol className="relative z-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {t.home.steps.map((s, i) => (
                <ScrubBlock
                  as="li"
                  key={s.step}
                  progress={stepsProgress}
                  range={[i * 0.08, Math.min(1, 0.72 + i * 0.09)]}
                  fromY={20}
                  toY={0}
                  fromScale={0.98}
                  toScale={1}
                >
                  <div className="grid h-full content-start gap-3 rounded-2xl border bg-card p-5">
                    <div className="flex items-center justify-between gap-3">
                      <span aria-hidden className="tabular-nums text-4xl font-extrabold text-primary">
                        {s.step}
                      </span>
                      <StepSpot step={s.step} progress={stepsProgress} range={STEP_RANGES[i]} />
                    </div>
                    <h3 className="text-lg font-bold">{s.title}</h3>
                    <p className="text-muted-foreground">{s.body}</p>
                  </div>
                </ScrubBlock>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section ref={bentoRef} aria-labelledby="constraints" className="overflow-x-clip border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="constraints" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.constraintsTitle}
          </h2>
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.proofs.map((proof) => {
              const Icon = PROOF_ICON[proof.id];
              return (
                <li key={proof.id} className="flex gap-4 lg:block">
                  <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <div className="lg:mt-3">
                    <h3 className="text-lg font-bold">{proof.title}</h3>
                    <p className="mt-1 text-muted-foreground">{proof.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2">
            {bento.map((tile, i) => (
              <ScrubBlock
                as="li"
                key={tile.kind}
                progress={bentoProgress}
                range={[(i % 2) * 0.08, Math.min(1, 0.84 + (i % 2) * 0.1)]}
                fromY={20}
                toY={0}
              >
                <figure className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-card transition-[border-color,box-shadow] duration-200 hover:border-border-strong hover:shadow-md">
                  <ScrubParallaxImage distance={6} className="border-b bg-background p-3 sm:p-4">
                    <EditorialArt
                      kind={tile.kind}
                      className={`h-44 w-full rounded-none bg-transparent object-contain outline-0 sm:h-52 ${ZOOM}`}
                    />
                  </ScrubParallaxImage>
                  <figcaption className="flex-1 p-5 text-muted-foreground">{tile.caption}</figcaption>
                </figure>
              </ScrubBlock>
            ))}
          </ul>
        </div>
      </section>

      <section ref={closingRef} aria-labelledby="closing" className="overflow-x-clip border-t pt-14 pb-2">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <ScrubBlock
            progress={closingProgress}
            range={[0, 0.95]}
            fromY={24}
            toY={0}
            fromScale={0.965}
            toScale={1}
            className="grid items-center gap-8 overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground [--ring:var(--primary-foreground)] sm:p-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]"
          >
            <div>
              <h2 id="closing" className="text-3xl font-extrabold sm:text-4xl">
                {t.home.closing.title}
              </h2>
              <p className="mt-3 max-w-[55ch] text-lg">{t.home.closing.body}</p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button asChild size="lg" variant="outline" className="group border-transparent text-foreground">
                  <Link href="/studio">
                    {t.home.closing.cta}
                    <ArrowRight
                      aria-hidden
                      className="transition-[translate] duration-150 ease-out motion-safe:group-hover:translate-x-1"
                    />
                  </Link>
                </Button>
                <Link
                  href="/studio?persona=maya"
                  className="inline-flex min-h-11 items-center rounded-lg border border-primary-foreground/45 px-4 font-bold transition-colors duration-150 hover:bg-primary-foreground/10"
                >
                  {t.home.closing.secondary}
                </Link>
              </div>
            </div>
            <ScrubBlock
              progress={closingProgress}
              range={[0.1, 1]}
              fromX={16}
              toX={0}
              fromRotate={2}
              toRotate={0}
            >
              <div className="rounded-2xl bg-background/95 p-3 shadow-sm dark:bg-card">
                <EditorialArt
                  kind="lens"
                  className="aspect-[16/10] w-full rounded-xl bg-transparent object-contain outline-0"
                />
              </div>
            </ScrubBlock>
          </ScrubBlock>
        </div>
      </section>
    </>
  );
}
