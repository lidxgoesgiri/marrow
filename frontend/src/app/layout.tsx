import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ServiceWorker } from "@/components/service-worker";
import { PREFS_BOOT_SCRIPT } from "@/lib/prefs-boot";
import "./globals.css";

// Self-hosted at build time by next/font, so text renders offline with no font CDN.
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-atkinson",
  display: "swap",
  // next/font has no metrics for this family; Verdana is the closest wide, open fallback.
  adjustFontFallback: false,
  fallback: ["Verdana", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: {
    default: "Marrow: grade understanding, not spelling",
    template: "%s · Marrow",
  },
  description:
    "A free active-recall studio that grades what you understood, not your spelling or handwriting. Works offline, no login.",
  applicationName: "Marrow",
};

export const viewport: Viewport = {
  themeColor: [{ color: "#faf8f4" }],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={atkinson.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only rounded-lg bg-primary px-4 py-3 font-bold text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
        >
          Skip to main content
        </a>
        <SiteHeader />
        <main id="main" tabIndex={-1} className="flex-1">
          {children}
        </main>
        <SiteFooter />
        <ServiceWorker />
      </body>
    </html>
  );
}
