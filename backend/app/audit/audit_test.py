import pytest

from app.audit.service import audit_recall
from app.demo.catalog import find_pack
from app.testkit.fixtures import tiny_pack


def run(text: str, jol: int = 50):
    return audit_recall(tiny_pack(), text, channel="keyboard", jol_confidence=jol)


def concept(report, concept_id):
    return next(c for c in report.concept_results if c.concept_id == concept_id)


def test_correct_spelling_scores_the_same_on_both_graders():
    report = run(
        "Cells take glucose and oxygen to the mitochondria, which leave carbon dioxide and water."
    )
    assert report.meaning_score == report.rigid_baseline.score == 100
    assert report.fairness_recovery_delta == 0
    assert report.rescued_tokens == []


def test_rigid_grader_penalizes_misspellings_that_marrow_rescues():
    report = run("the mitokndria use gluksa and oxigen, then make co2 and water")
    rescued = {(t.learner_token, t.matched_term, t.rescue_reason) for t in report.rescued_tokens}
    assert ("mitokndria", "mitochondria", "phonetic_match") in rescued
    assert "mitokndria" in report.rigid_baseline.penalized_tokens
    assert report.meaning_score == 100
    assert report.rigid_baseline.score < report.meaning_score
    assert report.fairness_recovery_delta == report.meaning_score - report.rigid_baseline.score


def test_spanish_word_counts_as_a_code_switch():
    report = run("glucose and oxygen go to the mitochondria, then co2 and agua leave the cell")
    water = next(t for t in report.rescued_tokens if t.learner_token == "agua")
    assert water.matched_term == "water"
    assert water.rescue_reason == "bilingual_codeswitch"
    assert water.rigid_grader_penalized is True


def test_missing_concept_is_a_blind_spot_with_its_missing_terms():
    report = run("glucose and oxygen go into the mitochondria to make energy")
    assert report.blind_spot_ids == ["waste"]
    waste = concept(report, "waste")
    assert waste.status == "blind_spot"
    assert waste.missing_terms == ["carbon dioxide", "water"]
    assert waste.evidence_quote is None


def test_half_covered_concept_is_partial():
    report = run("we need glucose in the mitochondria and we make water and carbon dioxide")
    inputs = concept(report, "inputs")
    assert inputs.status == "partial"
    assert inputs.matched_terms == ["glucose"]
    assert inputs.missing_terms == ["oxygen"]
    assert inputs.earned_ratio == 0.5


def test_meaning_score_is_the_weighted_share_of_covered_terms():
    # inputs 2/2 (weight 2) + mitochondria 1/1 (weight 2) + waste 0/2 (weight 1) = 4/5
    report = run("glucose and oxygen go into the mitochondria")
    assert report.meaning_score == 80


def test_evidence_quote_is_the_learners_own_sentence():
    report = run("Glucose and oxygen go in. The mitokndria is the powerhouse! co2 and water leave.")
    assert concept(report, "mitochondria").evidence_quote == "The mitokndria is the powerhouse!"


def test_causal_link_needs_both_ideas_and_a_connector_in_one_sentence():
    linked = run("glucose and oxygen make the mitochondria release energy. co2 and water leave.")
    split = run(
        "we have glucose and oxygen. the mitochondria are there. co2 and water leave the cell."
    )
    assert linked.causal_links_matched == ["fuel-to-energy"]
    assert split.causal_links_matched == []


def test_blank_recall_scores_zero_and_is_flagged():
    report = run("   ")
    assert report.meaning_score == 0
    assert report.anti_gaming_flags == ["too_short_to_verify"]


def test_three_word_recall_is_capped_at_15():
    report = run("glucose oxygen mitochondria")
    assert report.meaning_score == 15
    assert report.anti_gaming_flags == ["too_short_to_verify"]


def test_keyword_list_without_explanation_is_capped_at_50():
    report = run("glucose, oxygen, mitochondria, co2, water")
    assert report.meaning_score == 50
    assert report.rigid_baseline.score == 50
    assert report.anti_gaming_flags == ["keyword_list_without_explanation"]


def test_text_copied_from_the_lesson_is_capped_at_15():
    report = run(tiny_pack().source_text)
    assert report.meaning_score == 15
    assert "copied_from_lesson" in report.anti_gaming_flags


@pytest.mark.parametrize(
    ("jol", "band"), [(95, "overconfident"), (80, "well_calibrated"), (50, "underconfident")]
)
def test_calibration_compares_confidence_with_the_meaning_score(jol, band):
    report = run("glucose and oxygen go into the mitochondria", jol=jol)
    assert report.calibration.band == band
    assert report.calibration.gap == jol - 80


def test_tts_summary_reads_both_scores_and_the_next_step():
    report = run("glucose and oxygen go into the mitochondria")
    assert "80 percent" in report.tts_summary
    assert "Carbon dioxide and water are waste" in report.tts_summary


def test_one_word_of_a_two_word_term_is_not_enough():
    pack = find_pack("civics-checks-balances")
    report = audit_recall(
        pack, "The president is powerful and the courts are strong.", "keyboard", 50
    )
    assert "purpose" in report.blind_spot_ids


def test_each_word_of_a_multi_word_term_is_forgiven_on_its_own():
    report = run("glucose and oxygen go to the mitochondria, then carbn dyoxide and water leave")
    assert concept(report, "waste").status == "mastered"


def test_split_or_merged_words_still_count():
    report = run("glucose and oxygen go into the mito chondria and leave carbondioxide and water.")
    assert report.meaning_score == 100
