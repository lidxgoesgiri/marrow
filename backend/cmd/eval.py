"""Run the fairness and anti-gaming benchmark.

Usage (from backend/): uv run python cmd/eval.py
Writes evals/benchmark_report.json and ../docs/eval.md. Exits 1 if any case fails.
"""

import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app.audit.benchmark import run_benchmark, to_markdown  # noqa: E402


def main() -> int:
    report = run_benchmark()
    (BACKEND / "evals" / "benchmark_report.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    docs = BACKEND.parent / "docs"
    docs.mkdir(exist_ok=True)
    (docs / "eval.md").write_text(to_markdown(report), encoding="utf-8", newline="\n")
    for suite in report["suites"]:
        print(
            f"{suite['suite']:24} {suite['passed']}/{suite['cases']} pass  "
            f"strict {suite['mean_rigid']:5}  marrow {suite['mean_meaning']:5}  "
            f"restored {suite['mean_delta']:+}"
        )
    summary = report["summary"]
    print(
        f"total {summary['passed']}/{summary['cases']}  "
        f"anti-gaming false passes: {summary['anti_gaming_false_passes']}"
    )
    for case in report["cases"]:
        if not case["passed"]:
            print(f"FAIL {case['id']}: {'; '.join(case['problems'])}")
    return 0 if summary["passed"] == summary["cases"] else 1


if __name__ == "__main__":
    sys.exit(main())
