import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Marrow: grade understanding, not spelling",
    short_name: "Marrow",
    description: "Active recall that grades understanding, not spelling or handwriting. Works offline.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf8f4",
    theme_color: "#0e625b",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
