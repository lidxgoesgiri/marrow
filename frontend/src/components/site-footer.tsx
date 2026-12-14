import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t bg-background">
      <div className="mx-auto grid max-w-6xl gap-3 px-4 py-8 text-muted-foreground sm:px-6 md:flex md:items-center md:justify-between">
        <p>
          Every learner shown in Marrow is a synthetic sample. No login, no tracking, no ads.
        </p>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          <li>
            <Link href="/limits" className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4">
              Accessibility and limits
            </Link>
          </li>
          <li>
            <a
              href="https://github.com/lidxgoesgiri/marrow"
              className="inline-flex min-h-11 items-center font-bold text-link underline underline-offset-4"
            >
              Source code
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
