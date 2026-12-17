import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { AppProviders, SkipLink } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ServiceWorker } from "@/components/service-worker";
import { PREFS_BOOT_SCRIPT, THEME_COLOR } from "@/lib/prefs-boot";
import { SITE_URL } from "./route-metadata";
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

// Pages set their own title, description, and social cards (app/route-metadata.ts); these are the fallback.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Marrow | Practice recall with spelling support",
    template: "%s · Marrow",
  },
  description:
    "Practice recalling a lesson and see which key terms Marrow recognizes, including some spelling and scanning errors. Works offline after one visit.",
  applicationName: "Marrow",
  openGraph: {
    type: "website",
    siteName: "Marrow",
    locale: "en_US",
    title: "Marrow | Practice recall with spelling support",
    description:
      "Recall lessons by paper, keyboard, or voice. Marrow explains every rescued word, works offline after one visit, and needs no login.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Marrow | Practice recall with spelling support",
    description:
      "Compare two checks on one recall, practice missed ideas and review offline. No login needed.",
  },
};

// One theme-color for warm paper; the boot script and setPrefs switch it with the High contrast setting.
export const viewport: Viewport = {
  themeColor: THEME_COLOR.paper,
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
