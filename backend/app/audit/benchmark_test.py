from app.audit.benchmark import run_benchmark, to_markdown


def test_every_labelled_case_meets_its_expectation():
    report = run_benchmark()
    failing = {case["id"]: case["problems"] for case in report["cases"] if not case["passed"]}
    assert failing == {}
    assert report["summary"]["anti_gaming_false_passes"] == 0
    assert report["summary"]["cases"] >= 15


def test_benchmark_is_reproducible():
    assert run_benchmark() == run_benchmark()


def test_markdown_lists_every_case():
    report = run_benchmark()
    markdown = to_markdown(report)
    assert all(case["id"] in markdown for case in report["cases"])
