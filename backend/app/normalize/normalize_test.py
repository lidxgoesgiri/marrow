import pytest

from app.normalize.bilingual import translate
from app.normalize.compare import classify
from app.normalize.editdist import osa_distance
from app.normalize.phonetic import skeleton
from app.normalize.tokenizer import content_tokens, sentence_spans, stem, tokenize


def test_tokenize_folds_diacritics_and_keeps_original_offsets():
    text = "Oxígeno + CO₂"
    tokens = tokenize(text)
    assert [t.norm for t in tokens] == ["oxigeno", "co2"]
    assert text[tokens[0].start : tokens[0].end] == "Oxígeno"


def test_tokenize_keeps_ocr_pipe_inside_the_word():
    assert [t.norm for t in tokenize("ce|l")] == ["ce|l"]


def test_content_tokens_drop_function_words():
    tokens = content_tokens(tokenize("The cell is a unit of life"))
    assert [t.norm for t in tokens] == ["cell", "unit", "life"]


def test_formula_letters_stay_content_words():
    assert [t.norm for t in content_tokens(tokenize("V = I x R"))] == ["v", "i", "x", "r"]


@pytest.mark.parametrize(
    ("word", "expected"),
    [
        ("branches", "branch"),
        ("cells", "cell"),
        ("processes", "process"),
        ("causes", "cause"),
        ("glycolysis", "glycolysis"),
        ("glass", "glass"),
        ("gas", "gas"),
    ],
)
def test_stem_removes_plural_endings_only(word, expected):
    assert stem(word) == expected


def test_sentence_spans_split_on_end_punctuation_but_not_commas():
    text = "kalau resistance naik, current turun. Next idea!"
    spans = sentence_spans(text)
    assert [text[s:e].strip() for s, e in spans] == [
        "kalau resistance naik, current turun.",
        "Next idea!",
    ]


def test_osa_counts_adjacent_transposition_as_one_edit():
    assert osa_distance("glucose", "gulcose", 3) == 1


def test_osa_returns_limit_plus_one_when_too_far():
    assert osa_distance("mitochondria", "banana", 2) == 3


@pytest.mark.parametrize(
    ("learner", "target"),
    [
        ("mitokndria", "mitochondria"),
        ("gluksa", "glucose"),
        ("oksigen", "oxygen"),
        ("enrgy", "energy"),
        ("sitoplasm", "cytoplasm"),
        ("resistencia", "resistance"),
        ("legislatif", "legislative"),
    ],
)
def test_skeleton_matches_sound_alike_spellings(learner, target):
    assert skeleton(learner) == skeleton(target)


def test_skeleton_keeps_different_words_apart():
    assert skeleton("glucose") != skeleton("oxygen")


def test_translate_maps_indonesian_and_spanish_words_to_english():
    assert translate("sel") == "cell"
    assert translate("hambatan") == "resistance"
    assert translate("corriente") == "current"
    assert translate("arusnya") == "current"


def test_translate_ignores_english_words_and_false_friends():
    assert translate("cell") is None
    assert translate("air") is None  # Indonesian "water", but also an English word


@pytest.mark.parametrize(
    ("learner", "target", "reason"),
    [
        ("glucose", "glucose", "exact"),
        ("gluc0se", "glucose", "ocr_noise_fix"),
        ("rnitochondria", "mitochondria", "ocr_noise_fix"),
        ("m1tochondria", "mitochondria", "ocr_noise_fix"),
        ("ce|l", "cell", "ocr_noise_fix"),
        ("02", "o2", "ocr_noise_fix"),
        ("mitokndria", "mitochondria", "phonetic_match"),
        ("gucose", "glucose", "edit_distance"),
    ],
)
def test_classify_names_the_rescue_reason(learner, target, reason):
    assert classify(learner, target) == reason


def test_classify_accepts_a_matching_translation():
    assert classify("agua", "water", translated="water") == "bilingual_codeswitch"


@pytest.mark.parametrize(
    ("learner", "target"),
    [
        ("atb", "atp"),  # terms of 3 letters or less need an exact match
        ("well", "cell"),  # short terms need the same first letter
        ("banana", "glucose"),
        ("o", "oxygen"),
    ],
)
def test_classify_rejects_words_that_are_not_the_term(learner, target):
    assert classify(learner, target) is None


def test_classify_does_not_turn_an_antonym_into_a_typo():
    assert classify("increase", "decrease") is None


def test_classify_still_forgives_swapped_first_letters():
    assert classify("lgucose", "glucose") == "edit_distance"
