"""Invariants that must hold for any input, checked with generated text."""

from fractions import Fraction

from hypothesis import given, settings
from hypothesis import strategies as st

from app.audit.semantic_engine import weighted_percent
from app.audit.service import audit_recall
from app.demo.catalog import study_packs
from app.normalize.tokenizer import stem
from app.testkit.fixtures import tiny_pack

PACKS = [tiny_pack(), *study_packs()]
# Words of 6+ letters: shorter words also require the right first letter.
TERM_WORDS = sorted(
    {
        (kt.term, word)
        for p in PACKS
        for c in p.concepts
        for kt in c.key_terms
        for word in kt.term.split()
        if len(stem(word.lower())) >= 6
    }
)
TERMS = sorted({term for term, _ in TERM_WORDS})

any_pack = st.sampled_from(PACKS)
any_jol = st.integers(min_value=0, max_value=100)


@settings(derandomize=True, max_examples=150, deadline=None)
@given(pack=any_pack, text=st.text(max_size=400), jol=any_jol)
def test_scores_stay_between_0_and_100(pack, text, jol):
    report = audit_recall(pack, text, channel="keyboard", jol_confidence=jol)
    assert 0 <= report.rigid_baseline.score <= 100
    assert 0 <= report.meaning_score <= 100
    assert -100 <= report.calibration.gap <= 100


@settings(derandomize=True, max_examples=150, deadline=None)
@given(
    pack=any_pack,
    words=st.lists(st.sampled_from(TERMS + ["the", "and", "cell", "is"]), max_size=30),
)
def test_marrow_never_scores_below_the_rigid_grader(pack, words):
    report = audit_recall(pack, " ".join(words), channel="keyboard", jol_confidence=50)
    assert report.meaning_score >= report.rigid_baseline.score
    assert report.fairness_recovery_delta >= 0


@settings(derandomize=True, max_examples=200, deadline=None)
@given(pair=st.sampled_from(TERM_WORDS), data=st.data())
def test_one_swapped_letter_pair_in_a_long_word_is_still_rescued(pair, data):
    term, word = pair
    i = data.draw(st.integers(min_value=0, max_value=len(word) - 2))
    swapped = word[:i] + word[i + 1] + word[i] + word[i + 2 :]
    pack = next(p for p in PACKS if any(kt.term == term for c in p.concepts for kt in c.key_terms))
    text = f"the {term.replace(word, swapped)} is part of this lesson"
    report = audit_recall(pack, text, channel="keyboard", jol_confidence=50)
    matched = {t for c in report.concept_results for t in c.matched_terms}
    assert term in matched


keyboard_mash = st.lists(
    st.text(alphabet="bcdfghjklmnpqrstvwxz", min_size=2, max_size=9), min_size=1, max_size=40
)


@settings(derandomize=True, max_examples=200, deadline=None)
@given(pack=any_pack, words=keyboard_mash)
def test_keyboard_mash_never_passes(pack, words):
    report = audit_recall(pack, " ".join(words), channel="keyboard", jol_confidence=50)
    assert report.meaning_score <= 15


shapes = st.lists(
    st.tuples(st.integers(1, 5), st.integers(1, 6)).flatmap(
        lambda wn: st.tuples(st.just(wn[0]), st.integers(0, wn[1]), st.just(wn[1]))
    ),
    min_size=1,
    max_size=8,
)


@settings(derandomize=True, max_examples=500, deadline=None)
@given(parts=shapes)
def test_weighted_percent_is_the_exact_fraction_correctly_rounded(parts):
    # Exact arithmetic means the offline TypeScript engine gets the same float, whatever
    # order or summation method it uses.
    exact = (
        Fraction(100) * sum(Fraction(w * c, n) for w, c, n in parts) / sum(w for w, _, _ in parts)
    )
    assert weighted_percent(parts) == float(exact)
