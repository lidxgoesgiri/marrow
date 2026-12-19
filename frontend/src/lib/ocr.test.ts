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

/** The options Marrow gave Tesseract on its latest start. */
const lastOptions = () => vi.mocked(createWorker).mock.calls.at(-1)![2]!;

/** An offline cache that holds `files` under /ocr/. */
function cacheHolding(...files: string[]) {
  vi.stubGlobal("caches", { match: async (url: string) => (files.some((f) => url === `/ocr/${f}`) ? {} : undefined) });
}

beforeEach(() => {
  vi.mocked(createWorker).mockReset().mockResolvedValue(worker as never);
  worker.recognize.mockClear();
  worker.terminate.mockClear();
  vi.stubGlobal("window", { location: { origin: "http://localhost" } });
  vi.stubGlobal("navigator", { onLine: true });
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

  it("tries the download again after a failed one", async () => {
    vi.mocked(createWorker).mockRejectedValueOnce(new Error("offline"));
    const { saveReader } = await freshOcr();
    await saveReader().catch(() => {});
    await saveReader();
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  it("says the reader is unavailable when its worker cannot start", async () => {
    vi.mocked(createWorker).mockRejectedValueOnce("worker script failed to load");
    const { readOnDevice, ReaderUnavailable } = await freshOcr();
    await expect(readOnDevice(new Blob(), () => {})).rejects.toBeInstanceOf(ReaderUnavailable);
  });

  it("stops waiting when the language file does not load, which Tesseract only reports to its error handler", async () => {
    vi.mocked(createWorker).mockImplementationOnce(async (_langs, _oem, options) => {
      options?.errorHandler?.("Network error while fetching /ocr/eng.traineddata.gz");
      return new Promise(() => {});
    });
    const { readOnDevice, ReaderUnavailable } = await freshOcr();
    await expect(readOnDevice(new Blob(), () => {})).rejects.toBeInstanceOf(ReaderUnavailable);
  });

  it("offline, a reader that is not saved here fails at once without starting a worker", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    cacheHolding("worker.min.js", "tesseract-core-simd-lstm.wasm.js");
    const { readOnDevice, ReaderUnavailable } = await freshOcr();
    await expect(readOnDevice(new Blob(), () => {})).rejects.toBeInstanceOf(ReaderUnavailable);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("counts the reader as saved only with its worker, language file, and one core build cached", async () => {
    const { readerSaved } = await freshOcr();
    expect(await readerSaved()).toBe(false);
    cacheHolding("worker.min.js", "eng.traineddata.gz");
    expect(await readerSaved()).toBe(false);
    cacheHolding("worker.min.js", "eng.traineddata.gz", "tesseract-core-relaxedsimd-lstm.wasm.js");
    expect(await readerSaved()).toBe(true);
  });

  it("reports saving progress in order, and a second save joins the one running", async () => {
    let started!: () => void;
    vi.mocked(createWorker).mockImplementationOnce(
      () => new Promise((resolve) => (started = () => resolve(worker as never))),
    );
    const { saveReader } = await freshOcr();
    const first: number[] = [];
    const second: number[] = [];
    const saving = saveReader((f) => first.push(f));
    await vi.waitFor(() => expect(createWorker).toHaveBeenCalled());
    const log = lastOptions().logger!;
    log({ status: "loading tesseract core", progress: 0 } as never);
    log({ status: "loading tesseract core", progress: 1 } as never);
    const joined = saveReader((f) => second.push(f));
    log({ status: "loading language traineddata", progress: 1 } as never);
    started();
    await Promise.all([saving, joined]);
    expect(createWorker).toHaveBeenCalledOnce();
    expect(first).toEqual([...first].sort((a, b) => a - b));
    expect(first.at(-1)).toBe(1);
    expect(second[0]).toBe(first[2]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("asks Tesseract to report failures instead of throwing them in the page", async () => {
    const { saveReader } = await freshOcr();
    await saveReader();
    expect(lastOptions()).toMatchObject({ workerBlobURL: false, errorHandler: expect.any(Function) });
  });
});
