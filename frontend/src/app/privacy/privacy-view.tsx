"use client";

import { WipeDeviceButton } from "@/components/wipe-device";
import { useT } from "@/lib/i18n";

const LINK = "font-bold text-link underline underline-offset-4";
const COLS = ["sent", "to", "kept", "remove"] as const;

export function PrivacyView() {
  const { t } = useT();
  const p = t.privacy;

  return (
    <div className="mx-auto grid max-w-4xl gap-12 px-4 py-8 sm:px-6 sm:py-10">
      <div>
        <h1 className="text-3xl font-extrabold sm:text-4xl">{p.h1}</h1>
        <p className="mt-3 max-w-[65ch] text-lg text-muted-foreground">{p.lead}</p>
        <p className="mt-3 font-bold">{p.effective}</p>
      </div>

      <section className="grid gap-3">
        <h2 className="text-2xl font-bold">{p.operatorTitle}</h2>
        <p className="max-w-[65ch]">
          {p.operator} {p.contact.before}
          <a href="https://github.com/lidxgoesgiri/marrow/issues" className={LINK}>
            {p.contact.link}
          </a>
          {p.contact.after}
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="text-2xl font-bold">{p.summaryTitle}</h2>
        <ul className="grid max-w-[65ch] list-disc gap-2 pl-6 marker:text-primary">
          {p.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section className="grid gap-4">
        <h2 className="text-2xl font-bold">{p.flowsTitle}</h2>

        {/* A card per feature on narrow screens and at large text, so no column is squeezed */}
        <ul className="grid gap-3 lg:hidden">
          {p.rows.map((row) => (
            <li key={row.feature} className="grid gap-3 rounded-xl border bg-card p-4">
              <h3 className="text-lg font-bold">{row.feature}</h3>
              <dl className="grid gap-2">
                {COLS.map((col) => (
                  <div key={col}>
                    <dt className="text-sm font-bold text-muted-foreground">{p.cols[col]}</dt>
                    <dd>{row[col]}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>

        <div className="hidden rounded-xl border bg-card lg:block">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">{p.flowsTitle}</caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="px-3 py-3">
                  {p.cols.feature}
                </th>
                {COLS.map((col) => (
                  <th key={col} scope="col" className="px-3 py-3">
                    {p.cols[col]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.rows.map((row) => (
                <tr key={row.feature} className="border-b align-top last:border-0">
                  <th scope="row" className="px-3 py-3">
                    {row.feature}
                  </th>
                  {COLS.map((col) => (
                    <td key={col} className="px-3 py-3">
                      {row[col]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-2xl font-bold">{p.deviceTitle}</h2>
        <p className="max-w-[65ch]">{p.device}</p>
        <p className="max-w-[65ch]">{p.deviceErase}</p>
        <div className="max-w-sm">
          <WipeDeviceButton />
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="text-2xl font-bold">{p.hostingTitle}</h2>
        <p className="max-w-[65ch]">{p.hosting}</p>
        <a href="https://vercel.com/legal/privacy-policy" className={`${LINK} inline-flex min-h-11 w-fit items-center`}>
          {p.hostingLink}
        </a>
        <p className="max-w-[65ch]">{p.errorLogs}</p>
        <p className="max-w-[65ch]">{p.gemini}</p>
        <a href="https://ai.google.dev/gemini-api/terms" className={`${LINK} inline-flex min-h-11 w-fit items-center`}>
          {p.geminiLink}
        </a>
      </section>

      <section className="grid gap-3">
        <h2 className="text-2xl font-bold">{p.childrenTitle}</h2>
        <p className="max-w-[65ch]">{p.children}</p>
        <p className="max-w-[65ch]">{p.schools}</p>
      </section>
    </div>
  );
}
