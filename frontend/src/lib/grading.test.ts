import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiProblem, ApiUnreachable } from "@/lib/api/client";
import type { AuditResponse, SealedAudit } from "@/lib/api/types";
import { setServerState } from "@/lib/connection";
import { auditRecall, findPack } from "@/lib/engine";
import { buildLesson, gradeRecall } from "./grading";

const NOTES =
  "Photosynthesis is how plants make their own food. Plants take in sunlight, water, and " +
  "carbon dioxide. Chlorophyll in the leaves captures the sunlight.";
const NOT_TEXT = "Upload a PDF or a .txt file, or paste your notes.";

const network = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a lesson built on this device", () => {
  it("keeps the subject", async () => {
    network(false);
    const { pack } = await buildLesson({ title: "Photosynthesis", subject: "Biology", rawText: NOTES });
    expect(pack.subject).toBe("Biology");
  });

  it.each([
    ["over 4 MB", new Uint8Array(4 * 1024 * 1024 + 1).fill(97), "This file is larger than 4 MB."],
    ["not UTF-8", new Uint8Array([0x50, 0x6c, 0xff, 0x61]), NOT_TEXT],
    ["with a NUL byte", new TextEncoder().encode(`${NOTES}\0`), NOT_TEXT],
    ["a PDF named .txt", new TextEncoder().encode("%PDF-1.7 notes"), "Reading a PDF needs a connection."],
  ])("refuses a file %s, as the server does", async (_, bytes, message) => {
    network(false);
    await expect(buildLesson({ title: "Notes", file: new File([bytes], "notes.txt") })).rejects.toThrow(message);
  });

  it("blames a slow server, not the connection, when an online PDF goes unread", async () => {
    network(true);
    setServerState("reachable");
    vi.spyOn(api, "extract").mockRejectedValue(new ApiUnreachable("The server did not answer.", false));
    const pdf = new File([new TextEncoder().encode("%PDF-1.7 notes")], "notes.pdf");
    await expect(buildLesson({ title: "Notes", file: pdf })).rejects.toMatchObject({ code: "pdf_server_busy" });
  });

  it("reads any UTF-8 file as the server does, byte order mark included", async () => {
    network(false);
    const { pack } = await buildLesson({ title: "Notes", file: new File([`\ufeff${NOTES}`], "notes.md") });
    expect(pack.source_text).toBe(`\ufeff${NOTES}`);
  });
});

describe("api.extract", () => {
  it("sends empty notes, so the server can say they are too short", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ study_pack: null, warnings: [] }));
    vi.stubGlobal("fetch", fetch);
    await api.extract({ title: "Notes", rawText: "" });
    const body = fetch.mock.calls[0][1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get("raw_text")).toBe("");
  });
});

describe("the server's signed copy", () => {
  const pack = findPack("biology-respiration")!;
  const text = "The cell takes in glucose and oxygen. Mitochondria release energy as ATP.";
  const input = { pack, lessonSource: "bundled" as const, recallText: text, channel: "keyboard" as const, jol: 50 };

  function serverSends(change: (sealed: SealedAudit) => void) {
    const report = auditRecall(pack, text, "keyboard", 50);
    const sealed: SealedAudit = {
      pack,
      lesson_source: "bundled",
      report,
      repair: { covered: {}, updated_score: null, score_gain: 0, repaired_ids: [] },
    };
    change(sealed);
    const payload_b64 = Buffer.from(JSON.stringify(sealed)).toString("base64url");
    const envelope = { payload_b64, expires_at: "2099-01-01T00:00:00Z", rules_version: report.rules_version, signature: "x" };
    network(true);
    vi.spyOn(api, "audit").mockResolvedValue({ envelope, report } as AuditResponse);
  }

  it("is used when it gives the same verdict", async () => {
    serverSends(() => {});
    expect((await gradeRecall(input).signed)?.source).toBe("server");
  });

  it.each([
    [
      "an idea's status",
      ({ report }: SealedAudit) =>
        void (report.concept_results[0].status = report.concept_results[0].status === "mastered" ? "partial" : "mastered"),
    ],
    ["a conflict", ({ report }: SealedAudit) => void (report.concept_results[0].conflict = !report.concept_results[0].conflict)],
    ["an anti-gaming flag", ({ report }: SealedAudit) => void report.anti_gaming_flags.push("copied_from_lesson")],
  ])("is dropped when %s differs, even with the same scores", async (_, change) => {
    serverSends(change);
    expect(await gradeRecall(input).signed).toBeNull();
  });

  it("falls back quietly only when the network fails", async () => {
    network(true);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(api, "audit").mockRejectedValueOnce(new ApiUnreachable("offline", true));
    expect(await gradeRecall(input).signed).toBeNull();
    expect(log).not.toHaveBeenCalled();

    vi.spyOn(api, "audit").mockRejectedValueOnce(new ApiProblem(422, "validation_error", "Bad request."));
    expect(await gradeRecall(input).signed).toBeNull();
    expect(log).toHaveBeenCalledOnce();
  });
});
