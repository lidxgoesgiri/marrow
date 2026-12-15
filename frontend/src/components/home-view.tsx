"use client";

import Link from "next/link";
import { ArrowRight, Camera, FileCheck2, KeyRound, Scale, WifiOff } from "lucide-react";
import { FairnessWidget } from "@/components/fairness-widget";
import { EditorialArt, LessonIllustration, StepSpot } from "@/components/illustrations";
import { Reveal } from "@/components/motion-primitives";
import { RescueList } from "@/components/results/rescue-list";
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

const STAGGER = 0.06;
const CARD =
  "group flex h-full flex-col overflow-hidden rounded-2xl border bg-card transition-[translate,border-color,box-shadow] duration-200 ease-out hover:border-border-strong hover:shadow-md motion-safe:hover:-translate-y-1";
const ZOOM = "transition-[scale] duration-300 ease-out motion-safe:group-hover:scale-[1.03]";

export function HomeView() {
  const { t } = useT();
  const trust = [
    { value: `${benchmark.summary.passed}/${benchmark.summary.cases}`, label: t.home.trust.benchmark },
    t.home.trust.login,
    t.home.trust.offline,
  ];
  const bento = [
    { kind: "multimodal", caption: t.home.artCaption, span: "lg:col-span-3" },
    { kind: "offline", caption: t.home.bento.offline, span: "lg:col-span-2" },
    { kind: "review", caption: t.home.bento.review, span: "lg:col-span-2" },
    { kind: "calibration", caption: t.home.bento.calibration, span: "lg:col-span-3" },
  ] as const;

  return (
    <>
      <section className="paper-dots">
        <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:pt-14">
          <div className="max-w-xl lg:pt-6">
            <Reveal y={14} scale={false}>
              <h1 className="text-[clamp(1.75rem,8vw,2.25rem)] font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
                {t.home.h1}
              </h1>
              <p className="mt-5 text-lg text-muted-foreground sm:text-xl">{t.home.lead}</p>
            </Reveal>
            <Reveal y={14} scale={false} delay={STAGGER} className="mt-8 flex flex-wrap gap-3">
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
            </Reveal>
            <Reveal y={14} scale={false} delay={STAGGER * 2}>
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
            </Reveal>
          </div>
          <Reveal y={14} scale={false} delay={STAGGER}>
            <FairnessWidget />
          </Reveal>
        </div>
      </section>

      <section aria-labelledby="showcase" className="border-t bg-secondary/45">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <Reveal>
            <figure className="rounded-2xl border bg-card p-3 shadow-sm transition-[rotate,box-shadow] duration-300 ease-out hover:shadow-md motion-safe:-rotate-1 motion-safe:hover:rotate-0">
              {/* eslint-disable-next-line @next/next/no-img-element -- static export uses unoptimized local WebP cached by SW */}
              <img
                src="/art/maya-sample-note.webp"
                alt={t.home.showcase.photoAlt}
                width={1200}
                height={900}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full rounded-lg object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/15"
              />
              <figcaption className="mt-3 flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground">
                <span className="mr-auto">{t.home.showcase.photoCaption}</span>
                {t.home.showcase.badges.map((badge) => (
                  <Badge key={badge} variant="outline" className="border-border-strong">
                    {badge}
                  </Badge>
                ))}
              </figcaption>
            </figure>
          </Reveal>
          <Reveal delay={STAGGER}>
            <h2 id="showcase" className="text-2xl font-extrabold sm:text-3xl">
              {t.home.showcase.title}
            </h2>
            <p className="mt-3 max-w-[60ch] text-lg text-muted-foreground">{t.home.showcase.lead}</p>
            <h3 className="mt-6 font-bold">{t.home.showcase.readTitle}</h3>
            <div className="mt-3">
              <RescueList tokens={REPORTS.maya.rescued_tokens.slice(0, 4)} />
            </div>
            <div className="mt-6 flex gap-4 rounded-xl border bg-card p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                <FileCheck2 aria-hidden className="size-5" />
              </span>
              <div>
                <h3 className="font-bold">{t.home.showcase.proofTitle}</h3>
                <p className="mt-0.5 text-muted-foreground">{t.home.showcase.proofBody}</p>
              </div>
            </div>
            <Button asChild className="mt-6">
              <Link href="/studio?persona=maya">
                {t.home.showcase.cta}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </Reveal>
        </div>
      </section>

      <section aria-labelledby="personas" className="border-t">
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
                <Reveal as="li" key={p.id} delay={i * STAGGER}>
                  <div className={CARD}>
                    <div className="overflow-hidden border-b bg-background p-3">
                      <LessonIllustration packId={p.study_pack_id} decorative className={ZOOM} />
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
                </Reveal>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-labelledby="steps" className="border-t bg-secondary/45">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="steps" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.stepsTitle}
          </h2>
          <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.steps.map((s, i) => (
              <Reveal
                as="li"
                key={s.step}
                delay={i * STAGGER}
                // Dashed connector to the next step, only where the four cards sit in one row.
                className="relative lg:not-last:after:absolute lg:not-last:after:top-14 lg:not-last:after:left-full lg:not-last:after:w-5 lg:not-last:after:border-t-2 lg:not-last:after:border-dashed lg:not-last:after:border-border-strong"
              >
                <div className="grid h-full content-start gap-3 rounded-2xl border bg-card p-5">
                  <div className="flex items-center justify-between gap-3">
                    <span aria-hidden className="tabular-nums text-4xl font-extrabold text-primary">
                      {s.step}
                    </span>
                    <StepSpot step={s.step} />
                  </div>
                  <h3 className="text-lg font-bold">{s.title}</h3>
                  <p className="text-muted-foreground">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="constraints" className="border-t">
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
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {bento.map((tile, i) => (
              <Reveal as="li" key={tile.kind} delay={(i % 2) * STAGGER} className={tile.span}>
                <figure className="group h-full overflow-hidden rounded-2xl border bg-card">
                  <div className="overflow-hidden border-b">
                    <EditorialArt
                      kind={tile.kind}
                      className={`aspect-auto h-44 rounded-none outline-0 sm:h-52 ${ZOOM}`}
                    />
                  </div>
                  <figcaption className="p-4 text-muted-foreground">{tile.caption}</figcaption>
                </figure>
              </Reveal>
            ))}
          </ul>
          <p className="mt-8">
            <Link href="/limits" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-link underline underline-offset-4">
              {t.home.limitsLink}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </p>
        </div>
      </section>

      <section aria-labelledby="closing" className="border-t px-4 py-14 sm:px-6">
        <Reveal className="mx-auto grid max-w-6xl items-center gap-8 overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground [--ring:var(--primary-foreground)] sm:p-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <div>
            <h2 id="closing" className="text-3xl font-extrabold sm:text-4xl">
              {t.home.closing.title}
            </h2>
            <p className="mt-3 max-w-[55ch] text-lg">{t.home.closing.body}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg" variant="outline" className="border-transparent text-foreground">
                <Link href="/studio">
                  {t.home.closing.cta}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Link
                href="/limits"
                className="inline-flex min-h-11 items-center rounded-md px-2 font-bold underline underline-offset-4"
              >
                {t.home.closing.secondary}
              </Link>
            </div>
          </div>
          <EditorialArt kind="lens" className="outline-0" />
        </Reveal>
      </section>
    </>
  );
}
