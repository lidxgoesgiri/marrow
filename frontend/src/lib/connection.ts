"use client";

import { useSyncExternalStore } from "react";
import { api, ApiUnreachable } from "@/lib/api/client";

export type ServerState = "unknown" | "reachable" | "unreachable";
export type Connection = "checking" | "online" | "offline";
export type VisionProvider = "unknown" | "gemini" | "none";

let server: ServerState = "unknown";
let visionProvider: VisionProvider = "unknown";
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export function setServerState(next: ServerState) {
  if (server === next) return;
  server = next;
  notify();
}

export function setVisionProvider(next: VisionProvider) {
  if (visionProvider === next) return;
  visionProvider = next;
  notify();
}

export async function checkServer(): Promise<ServerState> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setServerState("unreachable");
    return server;
  }
  // A cold start can outlast the first try. Only a failed network means offline: a server
  // that stays slow leaves the badge on "checking", since grading never waits for it.
  for (const timeout of [4_000, 20_000]) {
    try {
      const health = await api.health(timeout);
      visionProvider = health.vision_provider;
      server = "reachable";
      notify();
      return server;
    } catch (err) {
      if (!(err instanceof ApiUnreachable) || err.offline) {
        server = "unreachable";
        notify();
        return server;
      }
    }
  }
  return server;
}

export const isOffline = () => snapshot() === "offline";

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

function visionSnapshot(): VisionProvider {
  return visionProvider;
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, snapshot, () => "checking");
}

export function useVisionProvider(): VisionProvider {
  return useSyncExternalStore(subscribe, visionSnapshot, () => "unknown");
}
