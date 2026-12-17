import type { MetadataRoute } from "next";
import { NOINDEX, ROUTES, SITE_URL } from "@/app/route-metadata";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return ROUTES.filter((path) => !NOINDEX.includes(path)).map((path) => ({ url: new URL(path, SITE_URL).href }));
}
