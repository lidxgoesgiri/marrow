"use client";

import Link from "next/link";
import { EditorialArt } from "@/components/illustrations";
import { useDocumentTitle } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

export function NotFoundView() {
  const { t } = useT();
  // Any address can be missing, so the header's per-route titles cannot name this page.
  useDocumentTitle(t.notFound.title);
  return (
    <div className="mx-auto grid max-w-2xl justify-items-start gap-6 px-4 py-14 sm:px-6">
      <EditorialArt kind="review" decorative loading="eager" className="max-w-sm" />
      <h1 className="text-3xl font-extrabold">{t.notFound.h1}</h1>
      <p className="text-lg text-muted-foreground">{t.notFound.body}</p>
      <Button asChild>
        <Link href="/">{t.notFound.cta}</Link>
      </Button>
    </div>
  );
}
