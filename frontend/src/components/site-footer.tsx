"use client";

import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { useT } from "@/lib/i18n";

const LINK = "inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4";

export function SiteFooter() {
  const { t } = useT();
  return (
    <footer className="mt-16 border-t bg-background">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-8 text-muted-foreground sm:px-6 lg:flex lg:items-center lg:justify-between lg:gap-10">
        <div className="flex gap-2.5">
          <BrandMark className="mt-0.5 size-6 shrink-0 text-primary" />
          <div className="grid max-w-[65ch] gap-1">
            <p>{t.footer.status}</p>
            <p>{t.footer.note}</p>
          </div>
        </div>
        <ul className="flex shrink-0 flex-wrap gap-x-5 gap-y-2">
          <li>
            <Link href="/privacy" className={LINK}>
              {t.footer.privacy}
            </Link>
          </li>
          <li>
            <Link href="/limits" className={LINK}>
              {t.footer.limits}
            </Link>
          </li>
          <li>
            <a href="https://github.com/lidxgoesgiri/marrow" className={LINK}>
              {t.footer.source}
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
