import time
from datetime import UTC, date, datetime

import pytest

from app.audit.envelope import SealedAudit, seal
from app.audit.semantic_engine import grade
from app.audit.service import audit_recall
from app.demo.catalog import find_pack, study_packs
from app.export.html_proof import build_proof_html
from app.normalize.tokenizer import tokenize
from app.repair.relations import relation_verdict
from app.repair.service import spaced_reviews
from app.study.model import ConceptNode, KeyTerm, MicroCheck, StudyPack
from app.testkit.fixtures import tiny_pack


def run(text: str, jol: int = 50):
    return audit_recall(tiny_pack(), text, channel="keyboard", jol_confidence=jol)


def concept(report, concept_id):
    return next(c for c in report.concept_results if c.concept_id == concept_id)


@pytest.mark.parametrize(
    "phrase",
    [
        "do not understand",
        "don’t understand",
        "dont understand",
        "no clue",
        "tidak mengerti",
        "belum paham",
        "kurang paham",
        "nggak ngerti",
        "gak ngerti",
    ],
)
def test_unsure_clause_earns_nothing_but_the_explanation_after_but_counts(phrase):
    text = f"I {phrase} glucose and oxygen, but the mitochondria release energy."
    report = run(text)
    assert concept(report, "inputs").status == "blind_spot"
    assert concept(report, "mitochondria").status == "mastered"


def test_contractions_and_sound_alikes_keep_correct_statements():
    text = "This stops won branch from becoming two powerful."
    report = audit_recall(find_pack("civics-checks-balances"), text, "keyboard", 75)
    assert concept(report, "purpose").status == "mastered"
    physics = find_pack("physics-ohms-law")
    text = "Resistance doesn't speed up the current, it slows it down."
    report = audit_recall(physics, text, "keyboard", 75)
    assert concept(report, "resistance").status == "mastered"
    text = (
        "Ohm's law says voltage equals current multiplied by resistance. Current is a flow of "
        "charge. Voltage is the push. Resistance slows the current down. Higher resistance "
        "means lower current."
    )
    assert audit_recall(physics, text, "keyboard", 75).meaning_score == 100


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


def test_text_copied_from_the_lesson_scores_zero_like_its_ideas():
    report = run(tiny_pack().source_text)
    assert report.meaning_score == report.rigid_baseline.score == 0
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
    # The open idea is read as its question; its label would give the answer away.
    assert "What two waste products are left over?" in report.tts_summary
    assert "Carbon dioxide and water are waste" not in report.tts_summary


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


def test_long_repetitive_recall_is_graded_quickly():
    pack = find_pack("physics-ohms-law")
    text = ("voltage current " * 200).strip()[:3000]
    started = time.perf_counter()
    audit_recall(pack, text, "keyboard", 50)
    assert time.perf_counter() - started < 3


def test_a_label_and_colon_do_not_hide_a_keyword_list():
    report = run("Notes: glucose, oxygen, mitochondria, co2, water")
    assert report.anti_gaming_flags == ["keyword_list_without_explanation"]
    assert report.meaning_score == 50


def test_terse_notes_with_arrows_are_not_a_keyword_list():
    report = run("glucose + oxygen -> mitochondria + co2 + water")
    assert "keyword_list_without_explanation" not in report.anti_gaming_flags


def test_an_antonym_does_not_count_as_the_answer():
    pack = find_pack("physics-ohms-law")
    text = (
        "Voltage is the push that drives current. Resistance slows the current. "
        "V = I x R. With more resistance the current increases."
    )
    report = audit_recall(pack, text, "keyboard", 50)
    inverse = next(c for c in report.concept_results if c.concept_id == "inverse")
    assert "decreases" in inverse.missing_terms
    assert report.meaning_score == report.rigid_baseline.score


def test_lesson_text_padded_with_junk_is_still_a_copy():
    pack = find_pack("biology-respiration")
    junk = " ".join(f"zq{i}x" for i in range(45))
    report = audit_recall(pack, f"{pack.source_text} {junk}", "keyboard", 50)
    assert "copied_from_lesson" in report.anti_gaming_flags
    assert report.meaning_score <= 15


def test_lesson_text_cut_into_short_pieces_is_still_a_copy():
    pack = find_pack("biology-respiration")
    words = pack.source_text.split()
    chunks = "; ".join(" ".join(words[i : i + 3]) for i in range(0, len(words), 3))
    report = audit_recall(pack, chunks, "keyboard", 50)
    assert "copied_from_lesson" in report.anti_gaming_flags


@pytest.mark.parametrize(
    "text",
    [
        "My notes: glucose oxygen mitochondria ATP energy carbon dioxide water cytoplasm glycolysis",
        "the glucose the oxygen the mitochondria the ATP the energy the carbon dioxide the water "
        "the cytoplasm the glycolysis",
    ],
)
def test_padding_a_keyword_list_does_not_hide_it(text):
    report = audit_recall(find_pack("biology-respiration"), text, "keyboard", 50)
    assert "keyword_list_without_explanation" in report.anti_gaming_flags
    assert report.meaning_score <= 50


def test_rescued_word_lists_stay_small_enough_to_sign():
    pack = find_pack("physics-ohms-law")
    letters = "abcdefghijklmnopqrstuvwxyz"
    words = []
    for i in range(250):
        word = list("resistance")
        j = i % 9
        word[j], word[j + 1] = word[j + 1], word[j]
        words.append("".join(word) + letters[i % 26] + letters[(i // 26) % 26])
    report = audit_recall(pack, " ".join(words)[:3000], "keyboard", 50)
    assert len(report.rescued_tokens) <= 30
    assert all(len(c.rescued_tokens) <= 30 for c in report.concept_results)
    seal(SealedAudit(pack=pack, lesson_source="bundled", report=report))


PHYSICS = "physics-ohms-law"
BIOLOGY = "biology-respiration"


def audit(pack_id: str, text: str):
    return audit_recall(find_pack(pack_id), text, channel="keyboard", jol_confidence=50)


def test_pasted_lesson_masters_nothing_and_every_idea_is_reviewed():
    pack = find_pack(BIOLOGY)
    report = audit(BIOLOGY, pack.source_text)
    assert report.anti_gaming_flags == ["copied_from_lesson"] and report.meaning_score == 0
    assert {c.status for c in report.concept_results} == {"blind_spot"}
    assert report.rescued_tokens == [] and report.rigid_baseline.matched_exact_terms == []
    assert "word for word" in report.concept_results[0].plain_feedback
    sealed = SealedAudit(pack=pack, lesson_source="bundled", report=report)
    assert len(spaced_reviews(sealed, date(2026, 12, 16))) == 2 * len(pack.concepts)
    assert "Key terms found" not in build_proof_html(
        sealed, None, datetime(2026, 12, 16, tzinfo=UTC)
    )


def test_a_word_the_lesson_uses_is_never_a_typo_of_a_key_term():
    report = audit(BIOLOGY, "Every living cell needs a steady supply to stay alive and working.")
    assert all(t.learner_token.lower() != "every" for t in report.rescued_tokens)
    report = audit(PHYSICS, "Electric things are fun and my teacher explains them very nicely.")
    assert report.rescued_tokens == []


def test_backwards_relationship_earns_nothing_for_that_idea():
    report = audit(PHYSICS, "When the resistance goes up, the current goes up too.")
    inverse = concept(report, "inverse")
    assert inverse.status == "blind_spot" and inverse.matched_terms == []
    assert inverse.plain_feedback.startswith("Check this idea")
    assert report.causal_links_matched == []
    assert report.rigid_baseline.score <= report.meaning_score


@pytest.mark.parametrize(
    "text",
    [
        "If the resistance goes up, the current goes down.",
        "More resistance does not mean more current.",
        "More resistance doesn't mean more current.",
        "More and more resistance makes the current weaker.",
        "The current is decreasing when the resistance gets higher and higher.",
        "When the voltage goes up and the resistance stays the same, the current goes up.",
    ],
)
def test_correct_or_negated_direction_is_not_called_backwards(text):
    assert not concept(audit(PHYSICS, text), "inverse").plain_feedback.startswith("Check")


def test_feedback_asks_a_question_instead_of_naming_the_missing_word():
    inverse = concept(audit(PHYSICS, "Resistance and current are linked in a circuit."), "inverse")
    assert inverse.status == "partial" and "decreases" not in inverse.plain_feedback
    assert inverse.plain_feedback.endswith("what happens to the current?")


def test_verdict_does_not_claim_matches_when_nothing_matched():
    report = audit(PHYSICS, "I like pizza and football and long walks by the sea.")
    assert report.meaning_score == 0
    assert report.rigid_baseline.verdict_summary.startswith("No key terms")


def test_evidence_quotes_the_sentence_that_holds_most_of_the_idea():
    report = audit(
        PHYSICS, "Current is a thing. Voltage equals current multiplied by resistance in a circuit."
    )
    assert concept(report, "ohms-law").evidence_quote.startswith("Voltage equals")


def test_a_short_sentence_that_states_a_direction_is_not_a_keyword_list():
    text = "If the resistance goes up, the current goes down."
    report = audit_recall(find_pack("physics-ohms-law"), text, "keyboard", 50)
    assert "keyword_list_without_explanation" not in report.anti_gaming_flags


def test_a_reason_after_the_claim_does_not_excuse_a_backwards_answer():
    text = "Adding more resistance makes more current flow because voltage pushes harder."
    report = audit(PHYSICS, text)
    assert concept(report, "inverse").plain_feedback.startswith("Check this idea")
    assert concept(report, "voltage").status == "mastered"


def test_text_without_any_key_term_is_not_called_a_keyword_list():
    report = audit(PHYSICS, "asdf qwer zxcv hjkl uiop bnm")
    assert report.meaning_score == 0 and report.anti_gaming_flags == []


@pytest.mark.parametrize(
    "text",
    [
        "Less resistance means less current.",
        "If you lower the resistance the current gets smaller.",
    ],
)
def test_both_sides_going_down_is_backwards_too(text):
    inverse = concept(audit(PHYSICS, text), "inverse")
    assert inverse.status == "blind_spot"
    assert inverse.plain_feedback.startswith("Check this idea")


@pytest.mark.parametrize(
    "text",
    [
        "Less resistance means more current.",
        "With less resistance the current is not smaller, it is bigger.",
        "The current gets smaller. Less light comes from the lamp.",
    ],
)
def test_one_side_going_down_is_not_backwards(text):
    assert not concept(audit(PHYSICS, text), "inverse").plain_feedback.startswith("Check")


def test_a_key_term_right_after_not_earns_nothing():
    denied = audit(PHYSICS, "Voltage is not the push. Resistance does not slow the current.")
    stated = audit(PHYSICS, "Voltage is the push. Resistance does slow the current.")
    assert denied.meaning_score < stated.meaning_score
    assert denied.rigid_baseline.score <= denied.meaning_score
    assert "push" not in concept(denied, "voltage").matched_terms


def test_a_correction_after_not_still_counts():
    text = "When resistance increases the current does not increase, it decreases."
    assert concept(audit(PHYSICS, text), "inverse").status == "mastered"


def test_a_causal_link_needs_the_cause_first_unless_the_sentence_says_from_or_by():
    assert audit(BIOLOGY, "ATP turns into glucose and oxygen.").causal_links_matched == []
    for text in ("Glucose and oxygen turn into ATP.", "ATP is made from glucose and oxygen."):
        assert audit(BIOLOGY, text).causal_links_matched == ["fuel-makes-atp"]


def test_calibration_neither_praises_a_paste_nor_claims_ideas_that_were_missed():
    pack = find_pack(BIOLOGY)
    assert audit_recall(pack, pack.source_text, "keyboard", 20).calibration.band == "overconfident"
    text = "The mitochondria are the powerhouse that releases energy for the cell."
    calibration = audit_recall(pack, text, "keyboard", 5).calibration
    assert calibration.band == "underconfident"
    assert "core ideas" not in calibration.plain_advice


def test_a_short_indonesian_sentence_with_a_verb_is_not_a_keyword_list():
    text = "DPR membuat undang-undang dan presiden menjalankan undang-undang."
    assert audit("civics-checks-balances", text).anti_gaming_flags == []


CIVICS = "civics-checks-balances"


def test_key_terms_from_different_sentences_earn_partial_credit():
    report = audit(BIOLOGY, "The energy comes from our food. ATP is a molecule in the cell.")
    atp = concept(report, "atp-energy")
    assert atp.status == "partial" and len(atp.matched_terms) == 1
    # A sentence that points back or adds to the one before goes on with it.
    report = audit(BIOLOGY, "The mitochondria release energy. It is stored as ATP.")
    assert concept(report, "atp-energy").status == "mastered"
    report = audit(BIOLOGY, "The cell takes in glucose. Oxygen is also taken in.")
    assert concept(report, "inputs").status == "mastered"


def test_a_recall_that_negates_every_idea_earns_nothing():
    text = (
        "Glucose and oxygen do not go in. Mitochondria do not release energy. Energy is not "
        "stored as ATP. Carbon dioxide and water are not waste. Glycolysis does not split "
        "glucose in the cytoplasm."
    )
    report = audit(BIOLOGY, text)
    assert report.meaning_score == report.rigid_baseline.score == 0
    assert all(item.conflict for item in report.concept_results)


def test_a_negation_takes_back_the_rest_of_its_statement_only():
    report = audit(BIOLOGY, "Mitochondria never release energy. The cell gets ATP somehow.")
    assert concept(report, "atp-energy").status != "mastered"
    report = audit(PHYSICS, "Resistance does not block current completely, it just reduces it.")
    assert concept(report, "resistance").status == "mastered"
    assert not any(item.conflict for item in report.concept_results)
    report = audit(CIVICS, "The president, not Congress, carries out the laws.")
    assert not any(item.conflict for item in report.concept_results)
    # "Without" turns a negation back: the cell needs both.
    report = audit(BIOLOGY, "Cells cannot live without glucose and oxygen.")
    assert concept(report, "inputs").matched_terms == ["glucose", "oxygen"]


@pytest.mark.parametrize(
    "text",
    [
        "Checks and balances make sure the president is not too powerful.",
        "Setiap cabang membatasi cabang lain supaya tidak ada yang terlalu berkuasa.",
        "Each branch can check the others so no branch gets to powerful.",
    ],
)
def test_an_idea_stated_with_a_negation_keeps_its_credit(text):
    assert concept(audit(CIVICS, text), "purpose").status == "mastered"


def test_to_is_only_read_as_too_after_a_linking_verb():
    report = audit(CIVICS, "Checks and balances give more power to powerful people in charge.")
    assert concept(report, "purpose").status == "blind_spot"


def test_a_sentence_against_the_practice_rule_is_a_conflict():
    report = audit(BIOLOGY, "Glycolysis happens in the mitochondria and makes oxygen.")
    assert concept(report, "mitochondria").conflict
    # Read statement by statement: Congress makes the laws, the president carries them out.
    sam = "Congress makes the laws and the president carries them out every day."
    assert concept(audit(CIVICS, sam), "executive").status == "mastered"
    assert not concept(audit(CIVICS, sam), "executive").conflict


def test_no_bundled_rule_calls_the_lesson_own_statement_of_an_idea_a_contradiction():
    # A first-recall conflict comes only from an "against" verdict, so the label must never get one.
    for pack in study_packs():
        for idea in pack.concepts:
            tokens = tokenize(idea.label)
            graded = grade(pack, idea.label, tokens, "marrow").concepts
            verdict = relation_verdict(pack.id, idea.id, list(graded), tokens, idea.label)
            assert verdict != "against", (pack.id, idea.id)


def test_lowering_both_sides_is_a_backwards_relationship_not_a_keyword_list():
    text = (
        "Current is a flow of charge. Voltage pushes the current along. Lowering the resistance "
        "lowers the current. Voltage equals current times resistance."
    )
    report = audit(PHYSICS, text)
    assert concept(report, "inverse").conflict
    assert report.anti_gaming_flags == []
    assert concept(report, "ohms-law").status == "mastered"


def test_wrong_statements_with_the_right_key_terms_earn_nothing():
    text = (
        "Carbon dioxide and water go into the cell as food. Glucose and oxygen are the waste that "
        "we breathe out. The mitochondria store the energy as glucose. ATP is a waste gas. "
        "Glycolysis happens in the mitochondria and makes oxygen."
    )
    report = audit(BIOLOGY, text)
    assert report.meaning_score == 0
    assert all(item.conflict for item in report.concept_results)


def test_sound_alike_spellings_in_a_lesson_from_own_notes_are_read():
    pack = StudyPack(
        id="own-photosynthesis",
        title="Photosynthesis",
        subject="Biology",
        reading_level="Grade 8",
        source_text="Chlorophyll in the leaves absorbs sunlight.",
        concepts=[
            ConceptNode(
                id="chlorophyll",
                label="Chlorophyll in the leaves absorbs sunlight",
                plain_definition="Chlorophyll in the leaves absorbs sunlight.",
                weight=1,
                key_terms=[KeyTerm(term="chlorophyll"), KeyTerm(term="leaves")],
                micro_check=MicroCheck(
                    prompt="What absorbs sunlight?", plain_hint="Chlorophyll in the leaves."
                ),
            )
        ],
    )
    report = audit_recall(pack, "The chlorofil in the leafs absorbs sunlite.", "keyboard", 50)
    assert report.meaning_score == 100
    assert {t.learner_token for t in report.rescued_tokens} == {"chlorofil", "leafs"}


def test_a_word_before_a_key_term_is_not_read_as_part_of_it():
    # "I like glucose" is not a split spelling of glucose: the exact word right after wins.
    report = audit_recall(
        find_pack("biology-respiration"), "I like glucose. I like mitochondria.", "keyboard", 60
    )
    assert not report.rescued_tokens
