import type { MetadataRoute } from "next";
import { THEME_COLOR } from "@/lib/prefs-boot";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Marrow | Practice recall with spelling support",
    short_name: "Marrow",
    description: "Practice recall with support for common spelling and scanning errors. Works offline after one visit.",
    start_url: "/",
    display: "standalone",
    background_color: THEME_COLOR.paper,
    theme_color: THEME_COLOR.paper,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
