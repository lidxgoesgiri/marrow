"use client";

import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { useT } from "@/lib/i18n";

export function SiteFooter() {
  const { t } = useT();
  return (
    <footer className="mt-16 border-t bg-background">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-8 text-muted-foreground sm:px-6 md:flex md:items-center md:justify-between">
        <p className="flex items-center gap-2.5">
          <BrandMark className="size-6 text-primary" />
          <span>{t.footer.note}</span>
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          <li>
            <Link href="/limits" className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4">
              {t.footer.limits}
            </Link>
          </li>
          <li>
            <a
              href="https://github.com/lidxgoesgiri/marrow"
              className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4"
            >
              {t.footer.source}
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
