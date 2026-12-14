import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export: the app must keep working from cache when the network drops.
  output: "export",
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
