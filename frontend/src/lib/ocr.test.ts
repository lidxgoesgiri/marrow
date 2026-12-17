import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorker } from "tesseract.js";

vi.mock("tesseract.js", () => ({ createWorker: vi.fn() }));

const worker = {
  recognize: vi.fn((): Promise<unknown> => new Promise(() => {})),
  terminate: vi.fn(async () => {}),
};

async function freshOcr() {
  vi.resetModules();
  return import("@/lib/ocr");
}

beforeEach(() => {
  vi.mocked(createWorker).mockReset().mockResolvedValue(worker as never);
  worker.recognize.mockClear();
  worker.terminate.mockClear();
  vi.stubGlobal("window", { location: { origin: "http://localhost" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("photo reading", () => {
  it("frees the decoded photo even when drawing it fails", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 800, height: 600, close }));
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    const { prepareImage } = await freshOcr();
    await expect(prepareImage(new Blob())).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it("stops the device reader when the photo step goes away mid-reading", async () => {
    const { readOnDevice } = await freshOcr();
    const leaving = new AbortController();
    void readOnDevice(new Blob(), () => {}, leaving.signal);
    await vi.waitFor(() => expect(worker.recognize).toHaveBeenCalled());
    expect(worker.terminate).not.toHaveBeenCalled();
    leaving.abort();
    expect(worker.terminate).toHaveBeenCalled();
  });

  it("downloads the reader once per visit, however often the photo tab opens", async () => {
    const { warmReader } = await freshOcr();
    await Promise.all([warmReader(), warmReader()]);
    await warmReader();
    expect(createWorker).toHaveBeenCalledOnce();
  });

  it("tries the download again after a failed one", async () => {
    vi.mocked(createWorker).mockRejectedValueOnce(new Error("offline"));
    const { warmReader } = await freshOcr();
    await warmReader().catch(() => {});
    await warmReader();
    expect(createWorker).toHaveBeenCalledTimes(2);
  });
});
