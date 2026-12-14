"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReadingComfort } from "@/components/reading-comfort";
import { dueReviews, todayIso, useDevice } from "@/lib/store";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/studio", label: "Studio" },
  { href: "/review", label: "Review" },
  { href: "/limits", label: "Accessibility" },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const device = useDevice();
  const due = dueReviews(device, todayIso()).length;

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2 rounded-md text-xl font-extrabold"
        >
          <svg aria-hidden viewBox="0 0 32 32" className="size-7 text-primary">
            <rect width="32" height="32" rx="8" fill="currentColor" />
            <path
              d="M8 22V10l8 8 8-8v12"
              fill="none"
              stroke="var(--primary-foreground)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Marrow
        </Link>

        <nav aria-label="Main" className="order-3 w-full sm:order-none sm:w-auto">
          <ul className="-mx-2 flex flex-wrap sm:mx-0">
            {NAV.map(({ href, label }) => {
              const active = pathname === href || pathname === `${href}/`;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-md px-2 font-bold sm:px-3 underline-offset-[10px] hover:text-foreground",
                      active
                        ? "text-foreground underline decoration-primary decoration-[3px]"
                        : "text-muted-foreground",
                    )}
                  >
                    {label}
                    {href === "/review" && due > 0 && (
                      <>
                        <span
                          aria-hidden
                          className="tabular-nums grid min-w-6 place-items-center rounded-full bg-primary px-1.5 text-sm text-primary-foreground"
                        >
                          {due}
                        </span>
                        <span className="sr-only">, {due} due today</span>
                      </>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto">
          <ReadingComfort />
        </div>
      </div>
    </header>
  );
}
