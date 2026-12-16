// Copies the bundled synthetic lessons and personas from the backend, the single source of
// truth, so the offline app ships the same data. A test fails if the copies drift.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "..", "backend", "app", "demo", "data");
const to = join(root, "src", "lib", "demo", "data");

mkdirSync(join(to, "packs"), { recursive: true });
for (const name of readdirSync(join(from, "packs"))) {
  copyFileSync(join(from, "packs", name), join(to, "packs", name));
}
for (const name of ["personas.json", "practice_rules.json"]) {
  copyFileSync(join(from, name), join(to, name));
}
// The /limits page quotes the benchmark summary; keep only the headline numbers.
const report = JSON.parse(readFileSync(join(root, "..", "backend", "evals", "benchmark_report.json"), "utf8"));
const evidence = join(root, "src", "lib", "evidence");
mkdirSync(evidence, { recursive: true });
const { rules_version, summary, suites } = report;
writeFileSync(join(evidence, "benchmark.json"), JSON.stringify({ rules_version, summary, suites }, null, 2) + "\n");
console.log(`synced demo data into ${to} and the benchmark summary into ${evidence}`);
