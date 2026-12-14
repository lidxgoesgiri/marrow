"use client";

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";

export type ServerState = "unknown" | "reachable" | "unreachable";
export type Connection = "checking" | "online" | "offline";

let server: ServerState = "unknown";
const listeners = new Set<() => void>();

export function setServerState(next: ServerState) {
  if (server === next) return;
  server = next;
  listeners.forEach((l) => l());
}

export async function checkServer(): Promise<ServerState> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setServerState("unreachable");
    return server;
  }
  try {
    await api.health();
    setServerState("reachable");
  } catch {
    setServerState("unreachable");
  }
  return server;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onOnline = () => {
    listener();
    void checkServer();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", listener);
  };
}

function snapshot(): Connection {
  if (!navigator.onLine || server === "unreachable") return "offline";
  return server === "reachable" ? "online" : "checking";
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, snapshot, () => "checking");
}
