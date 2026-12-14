"use client";

import { CloudOff, LoaderCircle, Wifi } from "lucide-react";
import { useConnection } from "@/lib/connection";
import { cn } from "@/lib/utils";

const LABEL = {
  online: "Connected",
  offline: "Offline mode — running locally",
  checking: "Checking connection",
} as const;

export function ConnectionBadge({ className }: { className?: string }) {
  const state = useConnection();
  const Icon = state === "online" ? Wifi : state === "offline" ? CloudOff : LoaderCircle;
  return (
    <span
      className={cn(
        "inline-flex min-h-8 items-center gap-2 rounded-full border px-3 py-1 text-sm font-bold",
        state === "offline"
          ? "border-blindspot/40 bg-blindspot-surface text-blindspot"
          : "border-border bg-card text-muted-foreground",
        className,
      )}
    >
      <Icon aria-hidden className={cn("size-4", state === "checking" && "motion-safe:animate-spin")} />
      {LABEL[state]}
    </span>
  );
}
