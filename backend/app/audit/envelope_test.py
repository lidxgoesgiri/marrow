from datetime import UTC, datetime

import pytest

from app.audit.envelope import unseal
from app.platform.apperr import AppError
from app.platform.config import get_settings
from app.platform.signing import sign
from app.testkit.fixtures import sealed_for


def test_result_saved_in_an_older_shape_is_refused_cleanly():
    payload = sealed_for("maya").model_dump(mode="json")
    del payload["report"]["tts_summary"]
    envelope = sign(payload, get_settings().hmac_secret, datetime.now(UTC))
    with pytest.raises(AppError) as error:
        unseal(envelope)
    assert error.value.status == 401
    assert error.value.code == "rules_version_mismatch"
