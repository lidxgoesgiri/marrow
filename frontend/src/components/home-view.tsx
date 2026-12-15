"use client";

import Link from "next/link";
import { ArrowRight, Camera, KeyRound, Scale, WifiOff } from "lucide-react";
import { FairnessWidget } from "@/components/fairness-widget";
import { EditorialArt, LessonIllustration, StepSpot } from "@/components/illustrations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { findPack, personas } from "@/lib/engine";
import { useT } from "@/lib/i18n";

const PROOF_ICON = {
  offline: WifiOff,
  privacy: KeyRound,
  channels: Camera,
  honest: Scale,
} as const;

export function HomeView() {
  const { t } = useT();

  return (
    <>
      <section className="mx-auto grid max-w-6xl items-start gap-10 px-4 pt-10 pb-14 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:pt-14">
        <div className="max-w-xl lg:pt-6">
          <h1 className="text-[clamp(1.75rem,8vw,2.25rem)] font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
            {t.home.h1}
          </h1>
          <p className="mt-5 text-lg text-muted-foreground sm:text-xl">{t.home.lead}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/studio">
                {t.home.startCta}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/studio?persona=maya">{t.home.mayaCta}</Link>
            </Button>
          </div>
        </div>
        <FairnessWidget />
      </section>

      <section aria-labelledby="personas" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="personas" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.personasTitle}
          </h2>
          <p className="mt-2 max-w-[65ch] text-muted-foreground">{t.home.personasLead}</p>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {personas().map((p) => {
              const pack = findPack(p.study_pack_id);
              const meta = t.personas[p.id];
              const subject = pack ? (t.subjects[pack.subject] ?? pack.subject) : "";
              return (
                <li
                  key={p.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border bg-card transition-[border-color,box-shadow] duration-200 ease-out hover:border-border-strong hover:shadow-sm"
                >
                  <div className="border-b bg-background p-3">
                    <LessonIllustration packId={p.study_pack_id} decorative />
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-xl font-bold">{p.name}</h3>
                      <Badge variant="outline" className="border-border-strong">
                        {t.home.syntheticBadge}
                      </Badge>
                    </div>
                    <p className="mt-1 font-bold text-muted-foreground">{meta?.profile ?? p.profile}</p>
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
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-labelledby="steps" className="border-t">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="steps" className="text-2xl font-extrabold sm:text-3xl">
            {t.home.stepsTitle}
          </h2>
          <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {t.home.steps.map((s) => (
              <li key={s.step} className="grid content-start gap-3 rounded-2xl border bg-card p-5">
                <div className="flex items-center justify-between gap-3">
                  <span aria-hidden className="tabular-nums text-4xl font-extrabold text-primary">
                    {s.step}
                  </span>
                  <StepSpot step={s.step} />
                </div>
                <h3 className="text-lg font-bold">{s.title}</h3>
                <p className="text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="constraints" className="border-t">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div>
            <h2 id="constraints" className="text-2xl font-extrabold sm:text-3xl">
              {t.home.constraintsTitle}
            </h2>
            <ul className="mt-8 grid gap-6 sm:grid-cols-2">
              {t.home.proofs.map((proof) => {
                const Icon = PROOF_ICON[proof.id];
                return (
                  <li key={proof.id} className="flex gap-4">
                    <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                      <Icon aria-hidden className="size-5" />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold">{proof.title}</h3>
                      <p className="mt-1 text-muted-foreground">{proof.body}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-8">
              <Link href="/limits" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-link underline underline-offset-4">
                {t.home.limitsLink}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </p>
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <EditorialArt kind="multimodal" />
            <p className="mt-3 text-sm text-muted-foreground">{t.home.artCaption}</p>
          </div>
        </div>
      </section>
    </>
  );
}
