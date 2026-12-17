// Thin fetch wrapper for the Marrow API. Two failure kinds matter to the UI:
// ApiProblem: the server answered with a reason the learner can act on (show `detail`).
// ApiUnreachable: no usable answer (offline, timeout, 5xx, rate limit), so grade locally.
import type {
  AuditRequest,
  AuditResponse,
  ExtractResponse,
  Health,
  OcrResult,
  RecallSource,
  RepairRequest,
  RepairResponse,
  SignedAuditEnvelope,
} from "./types";

const BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/$/, "");

export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
  ) {
    super(detail);
  }
}

export class ApiUnreachable extends Error {
  /** `offline` is true when the network itself failed, false for a slow or failing server. */
  constructor(
    message: string,
    readonly offline = false,
  ) {
    super(message);
  }
}

interface Problem {
  detail?: string;
  code?: string;
}

async function send(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/v1${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    // A timeout is a slow server (cold start), not a lost connection.
    const slow = err instanceof DOMException && err.name === "TimeoutError";
    throw new ApiUnreachable("The server did not answer.", !slow);
  }
  if (res.ok) return res;
  const isProblem = res.headers.get("content-type")?.includes("application/problem+json");
  if (isProblem && res.status >= 400 && res.status < 500 && res.status !== 429) {
    const body = (await res.json().catch(() => ({}))) as Problem;
    throw new ApiProblem(res.status, body.code ?? "error", body.detail ?? "The request was rejected.");
  }
  throw new ApiUnreachable(`The server answered ${res.status}.`);
}

async function postJson<T>(path: string, body: unknown, timeoutMs = 10_000): Promise<T> {
  const res = await send(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
  return (await res.json()) as T;
}

async function postText(path: string, body: unknown): Promise<string> {
  const res = await send(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    10_000,
  );
  return res.text();
}

export const api = {
  async health(timeoutMs = 4_000): Promise<Health> {
    const res = await send("/health", { method: "GET" }, timeoutMs);
    return (await res.json()) as Health;
  },
  audit: (body: AuditRequest) => postJson<AuditResponse>("/audits", body),
  repair: (body: RepairRequest) => postJson<RepairResponse>("/audits/repair", body),
  proofHtml: (envelope: SignedAuditEnvelope, learnerAlias: string | null, baseDateIso: string, recallSource?: RecallSource) =>
    postText("/exports/proof-html", { envelope, learner_alias: learnerAlias, base_date_iso: baseDateIso, recall_source: recallSource }),
  spacedIcs: (envelope: SignedAuditEnvelope, baseDateIso: string) =>
    postText("/exports/spaced-ics", { envelope, base_date_iso: baseDateIso }),
  async transcribe(image: Blob): Promise<OcrResult> {
    const form = new FormData();
    form.append("image", image, "recall-photo");
    // Only reached from the consent dialog; the server refuses photos sent without it.
    form.append("consent", "true");
    const res = await send("/ocr/transcribe", { method: "POST", body: form }, 30_000);
    return (await res.json()) as OcrResult;
  },
  async extract(fields: { title: string; subject?: string; rawText?: string; file?: File }) {
    const form = new FormData();
    form.append("title", fields.title);
    if (fields.subject) form.append("subject", fields.subject);
    if (fields.rawText !== undefined) form.append("raw_text", fields.rawText);
    if (fields.file) form.append("file", fields.file);
    const res = await send("/study-packs/extract", { method: "POST", body: form }, 20_000);
    return (await res.json()) as ExtractResponse;
  },
};

/** Read the signed payload the server sealed (base64url JSON, no padding). */
export function decodeEnvelope<T>(envelope: SignedAuditEnvelope): T {
  const b64 = envelope.payload_b64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
