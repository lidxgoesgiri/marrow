"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { LanguageToggle } from "@/components/language-toggle";
import { ReadingComfort } from "@/components/reading-comfort";
import { useT } from "@/lib/i18n";
import { dueReviews, todayIso, useDevice } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Keeps the tab title in the interface language; Next.js writes the English one from the page metadata. */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    if (!title) return;
    const sync = () => {
      if (document.title !== title) document.title = title;
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [title]);
}

export function SiteHeader() {
  const pathname = usePathname();
  const device = useDevice();
  const due = dueReviews(device, todayIso()).length;
  const { t } = useT();
  const ref = useRef<HTMLElement>(null);
  const [pinned, setPinned] = useState(true);

  // With large text on a small screen the header grows to several rows. Stuck to the top it
  // would hide most of the page, so past a quarter of the screen it scrolls away instead.
  // Its height also sets how far below it a scrolled-to heading lands.
  useEffect(() => {
    const header = ref.current;
    if (!header) return;
    const fit = () => {
      const pin = header.offsetHeight <= window.innerHeight / 4;
      setPinned(pin);
      document.documentElement.style.setProperty("--header-h", pin ? `${header.offsetHeight}px` : "0px");
    };
    fit(); // now, before a sample link scrolls to its results
    const observer = new ResizeObserver(fit);
    observer.observe(header);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  const nav = [
    { href: "/studio", label: t.nav.studio },
    { href: "/review", label: t.nav.review },
    { href: "/limits", label: t.nav.limits },
  ] as const;

  const clean = pathname.replace(/\/$/, "") || "/";
  useDocumentTitle(t.pageTitles[clean as keyof typeof t.pageTitles]);

  return (
    // The three-column row needs 64rem of header: a rem-sized container query, unlike lg:, also
    // falls back to the wrapping row when large text makes the content wider than the screen.
    <header ref={ref} className={cn("@container top-0 z-40 border-b bg-background", pinned && "sticky")}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 max-[400px]:gap-x-2 max-[400px]:px-3 max-[400px]:py-1 sm:py-3 sm:px-6 @min-[64rem]:grid @min-[64rem]:grid-cols-[1fr_auto_1fr] @min-[64rem]:gap-4">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 rounded-md pr-1 text-xl font-extrabold tracking-tight @min-[64rem]:justify-self-start"
        >
          <BrandMark className="size-8 text-primary" />
          <span className="max-[355px]:sr-only">Marrow</span>
        </Link>

        <nav
          aria-label={t.nav.ariaLabel}
          className="order-last w-full min-w-0 sm:order-none sm:w-auto @min-[64rem]:justify-self-center"
        >
          <ul className="-mx-2 flex flex-wrap items-center justify-between border-t pt-1 sm:mx-0 sm:justify-start sm:border-0 sm:pt-0">
            {nav.map(({ href, label }) => {
              const active = pathname === href || pathname === `${href}/`;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-md px-2 font-bold max-[400px]:px-1 max-[400px]:text-sm sm:px-3 underline-offset-[10px] hover:text-foreground",
                      active
                        ? "text-foreground underline decoration-primary decoration-[3px]"
                        : "text-muted-foreground",
                    )}
                  >
                    {href === "/limits" ? (
                      <>
                        {/* Complementary breakpoints: exactly one label shows at every width. */}
                        <span className="max-[401px]:sr-only">{label}</span>
                        <span aria-hidden className="min-[401px]:hidden">
                          {t.nav.limitsShort}
                        </span>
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

        <div className="ml-auto flex items-center gap-2 @min-[64rem]:ml-0 @min-[64rem]:justify-self-end">
          <LanguageToggle />
          <ReadingComfort />
        </div>
      </div>
    </header>
  );
}
