"""Judgment of learning: compare the confidence a learner set before seeing
results with the meaning score they earned."""

from app.audit.model import CalibrationInsight

BAND_WIDTH = 12

_ADVICE = {
    "overconfident": "You felt more sure than your recall showed. Start with the blind spots below.",
    "underconfident": "You know more than you thought. Your recall covered the core ideas.",
    "well_calibrated": "Your confidence matched your recall. Keep checking yourself this way.",
}


def calibrate(jol_confidence: int, meaning_score: int) -> CalibrationInsight:
    gap = jol_confidence - meaning_score
    if gap > BAND_WIDTH:
        band = "overconfident"
    elif gap < -BAND_WIDTH:
        band = "underconfident"
    else:
        band = "well_calibrated"
    return CalibrationInsight(
        jol_confidence=jol_confidence,
        meaning_score=meaning_score,
        gap=gap,
        band=band,
        plain_advice=_ADVICE[band],
    )
