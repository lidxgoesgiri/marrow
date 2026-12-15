import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProviders, SkipLink } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ServiceWorker } from "@/components/service-worker";
import { PREFS_BOOT_SCRIPT } from "@/lib/prefs-boot";
import "./globals.css";

// Self-hosted SIL OFL variable font files: zero CDN dependency at build time or runtime.
const atkinson = localFont({
  src: [
    { path: "./fonts/atkinson-latin-ext.woff2", weight: "200 800", style: "normal" },
    { path: "./fonts/atkinson-latin.woff2", weight: "200 800", style: "normal" },
  ],
  variable: "--font-atkinson",
  display: "swap",
  fallback: ["Verdana", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://marrow-one-alpha.vercel.app"),
  title: {
    default: "Marrow: grade understanding, not spelling",
    template: "%s · Marrow",
  },
  description:
    "A free active-recall studio that grades what you understood, not your spelling or handwriting. Works offline, no login.",
  applicationName: "Marrow",
  openGraph: {
    type: "website",
    siteName: "Marrow",
    title: "Marrow: grade understanding, not spelling",
    description:
      "Recall lessons by paper, keyboard, or voice. Marrow explains every rescued word, works offline, and needs no login.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Marrow: grade understanding, not spelling",
    description:
      "Active recall that grades ideas, not spelling or neatness. Works offline with zero login.",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f4" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={atkinson.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <AppProviders>
          <SkipLink />
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1">
            {children}
          </main>
          <SiteFooter />
          <ServiceWorker />
        </AppProviders>
      </body>
    </html>
  );
}
