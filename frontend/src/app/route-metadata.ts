import type { Metadata } from "next";

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://marrow-one-alpha.vercel.app";

export const ROUTES = ["/", "/studio", "/review", "/limits", "/privacy"] as const;

// The review queue shows only what one browser saved, so search engines skip it and the sitemap leaves it out.
export const NOINDEX: readonly (typeof ROUTES)[number][] = ["/review"];

// The social card in app/ (opengraph-image.png). Its alt text repeats opengraph-image.alt.txt,
// which covers the home and 404 pages; a page with its own openGraph loses the file-based image.
const CARD = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "Marrow. Spelling should not cost you the idea. In a synthetic sample, one recall scores 19% on an exact-spelling check and 85% on Marrow's check, 66 points higher.",
};

/**
 * Title, description, canonical address, and social cards for one page. Next.js replaces a parent's
 * openGraph and twitter objects whole, so every page repeats the shared fields through this helper.
 */
export function routeMetadata(path: (typeof ROUTES)[number], title: string, description: string): Metadata {
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    robots: NOINDEX.includes(path) ? { index: false } : undefined,
    openGraph: { type: "website", siteName: "Marrow", locale: "en_US", url: path, title, description, images: [CARD] },
    twitter: { card: "summary_large_image", title, description, images: [CARD] },
  };
}
