"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import benchmark from "@/lib/evidence/benchmark.json";
import { useT } from "@/lib/i18n";

export function LimitsContent({
  relationChecked,
  sampleQuestions,
  studyWords,
}: {
  relationChecked: number;
  sampleQuestions: number;
  studyWords: number;
}) {
  const { t, formatNumber } = useT();
  const { summary, suites } = benchmark;

  return (
    <div className="mx-auto grid max-w-4xl gap-14 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">{t.limits.h1}</h1>
        <p className="mt-3 max-w-[65ch] text-lg text-muted-foreground">{t.limits.lead}</p>
      </div>

      <ol className="grid gap-10">
        {t.limits.questions.map((item, i) => (
          <li key={item.q} className="grid gap-3 border-t-2 border-foreground pt-5">
            <h2 className="text-2xl font-bold">
              <span className="tabular-nums text-primary">{i + 1}. </span>
              {item.q}
            </h2>
            <p className="max-w-[65ch] text-lg">{item.a}</p>
            <ul className="grid max-w-[65ch] list-disc gap-1 pl-6 text-muted-foreground marker:text-primary">
              {item.evidence.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </li>
        ))}

        <li className="grid gap-4 border-t-2 border-foreground pt-5">
          <h2 className="text-2xl font-bold">
            <span className="tabular-nums text-primary">5. </span>
            {t.limits.q5Title}
          </h2>
          <p className="max-w-[65ch] text-lg">{t.limits.q5Body(summary.cases)}</p>

          <div className="grid gap-3 rounded-xl border bg-card p-4 sm:p-0">
            <p className="font-bold sm:border-b sm:px-4 sm:py-3">
              {t.limits.benchSummary(summary.passed, summary.cases, summary.anti_gaming_false_passes)}
            </p>

            {/* Stacked card layout on narrow screens so no score column ever hides off-screen */}
            <ul className="grid gap-3 sm:hidden">
              {suites.map((s) => (
                <li key={s.suite} className="grid gap-2 rounded-lg border bg-background p-3.5">
                  <p className="font-bold">{t.limits.suiteLabels[s.suite] ?? s.label}</p>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="text-muted-foreground">{t.limits.colCases}</dt>
                      <dd className="tabular-nums font-bold">{s.cases}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t.limits.colStrictShort}</dt>
                      <dd className="tabular-nums font-bold">{formatNumber(s.mean_rigid)}%</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t.limits.colMarrow}</dt>
                      <dd className="tabular-nums font-extrabold text-primary">{formatNumber(s.mean_meaning)}%</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>

            {/* Full semantic table on tablet/desktop with keyboard-focusable region fallback */}
            <div
              tabIndex={0}
              role="region"
              aria-label={t.limits.benchRegionAria}
              className="hidden overflow-x-auto sm:block"
            >
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">{t.limits.benchCaptionSr(summary.cases)}</caption>
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="px-4 py-3">{t.limits.colGroup}</th>
                    <th scope="col" className="tabular-nums px-4 py-3 text-right">{t.limits.colCases}</th>
                    <th scope="col" className="tabular-nums px-4 py-3 text-right">{t.limits.colStrict}</th>
                    <th scope="col" className="tabular-nums px-4 py-3 text-right">{t.limits.colMarrow}</th>
                  </tr>
                </thead>
                <tbody>
                  {suites.map((s) => (
                    <tr key={s.suite} className="border-b last:border-0">
                      <th scope="row" className="px-4 py-3 font-normal">
                        {t.limits.suiteLabels[s.suite] ?? s.label}
                      </th>
                      <td className="tabular-nums px-4 py-3 text-right">{s.cases}</td>
                      <td className="tabular-nums px-4 py-3 text-right">{formatNumber(s.mean_rigid)}%</td>
                      <td className="tabular-nums px-4 py-3 text-right font-bold">{formatNumber(s.mean_meaning)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <ul className="grid max-w-[65ch] list-disc gap-1 pl-6 text-muted-foreground marker:text-primary">
            {t.limits.q5Evidence.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </li>
      </ol>

      <section aria-labelledby="limits-heading" className="grid gap-4">
        <h2 id="limits-heading" className="text-2xl font-bold">
          {t.limits.knownLimitsTitle}
        </h2>
        <ul className="grid max-w-[65ch] list-disc gap-2 pl-6 marker:text-primary">
          {t.limits.knownLimits(relationChecked, sampleQuestions, studyWords).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p>
          <Link href="/studio" className="inline-flex min-h-11 items-center gap-1.5 font-bold text-link underline underline-offset-4">
            {t.limits.tryStudio}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </p>
      </section>
    </div>
  );
}
