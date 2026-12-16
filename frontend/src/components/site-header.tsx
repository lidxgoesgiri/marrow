"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LanguageToggle } from "@/components/language-toggle";
import { ReadingComfort } from "@/components/reading-comfort";
import { useT } from "@/lib/i18n";
import { dueReviews, todayIso, useDevice } from "@/lib/store";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const pathname = usePathname();
  const device = useDevice();
  const due = dueReviews(device, todayIso()).length;
  const { t, lang } = useT();

  const nav = [
    { href: "/studio", label: t.nav.studio },
    { href: "/review", label: t.nav.review },
    { href: "/limits", label: t.nav.limits },
  ] as const;

  useEffect(() => {
    const clean = pathname.replace(/\/$/, "") || "/";
    const title = t.pageTitles[clean as keyof typeof t.pageTitles];
    if (!title) return;
    const sync = () => {
      if (document.title !== title) document.title = title;
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [pathname, t]);

  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 max-[400px]:gap-x-2 max-[400px]:px-3 max-[400px]:py-1 sm:py-3 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-4">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 rounded-md pr-1 text-xl font-extrabold tracking-tight lg:justify-self-start"
        >
          <BrandMark className="size-8 text-primary" />
          <span className="max-[355px]:sr-only">Marrow</span>
        </Link>

        <nav aria-label={t.nav.ariaLabel} className="order-last w-full min-w-0 sm:order-none sm:w-auto lg:justify-self-center">
          <ul className="-mx-2 flex flex-wrap items-center justify-between border-t pt-1 sm:mx-0 sm:justify-start sm:border-0 sm:pt-0">
            {nav.map(({ href, label }) => {
              const active = pathname === href || pathname === `${href}/`;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-md px-2 font-bold max-[400px]:px-1 max-[400px]:text-sm whitespace-nowrap sm:px-3 underline-offset-[10px] hover:text-foreground",
                      active
                        ? "text-foreground underline decoration-primary decoration-[3px]"
                        : "text-muted-foreground",
                    )}
                  >
                    {href === "/limits" ? (
                      <>
                        <span className="max-[400px]:sr-only">{label}</span>
                        <span aria-hidden className="min-[401px]:hidden">{lang === "id" ? "Akses" : "Access"}</span>
                      </>
                    ) : label}
                    {href === "/review" && due > 0 && (
                      <>
                        <span
                          aria-hidden
                          className="tabular-nums grid min-w-6 place-items-center rounded-full bg-primary px-1.5 text-sm text-primary-foreground"
                        >
                          {due}
                        </span>
                        <span className="sr-only">{t.nav.dueTodaySr(due)}</span>
                      </>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0 lg:justify-self-end">
          <LanguageToggle />
          <ReadingComfort />
        </div>
      </div>
    </header>
  );
}
