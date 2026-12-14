// Copies the browser OCR engine and English model into public/ocr so offline photo
// reading never depends on a third-party CDN. Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "ocr");
const tesseract = dirname(require.resolve("tesseract.js/package.json"));
const core = dirname(require.resolve("tesseract.js-core/package.json", { paths: [tesseract] }));
const lang = dirname(require.resolve("@tesseract.js-data/eng/package.json"));

mkdirSync(out, { recursive: true });
const files = [
  [join(tesseract, "dist", "worker.min.js"), "worker.min.js"],
  ...["", "-simd", "-relaxedsimd"].map((v) => [
    join(core, `tesseract-core${v}-lstm.wasm.js`),
    `tesseract-core${v}-lstm.wasm.js`,
  ]),
  [join(lang, "4.0.0_best_int", "eng.traineddata.gz"), "eng.traineddata.gz"],
];
for (const [from, name] of files) copyFileSync(from, join(out, name));
console.log(`copied ${files.length} OCR assets to public/ocr`);
