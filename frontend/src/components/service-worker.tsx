"use client";

import { useEffect } from "react";

/** Registers the offline cache in production builds only (it would fight hot reload in dev). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // No offline cache this visit; the app still works online.
    });
  }, []);
  return null;
}
