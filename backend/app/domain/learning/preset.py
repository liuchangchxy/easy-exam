"""Review-preset vocabulary: which candidate set a request draws from.

CR-29 defines the review views, and BR-238 separates two things the old code
conflated: the *view* the learner chose (到期 / 错题 / 薄弱 / 斩杀) and the
*session mode* used to practise it. The 薄弱 view starts an ordinary
``PRACTICE`` session, while a row whose primary reason is 到期 starts ``FSRS``;
the 错题 view starts ``MISTAKE`` and the 斩杀 view ``ELIMINATION``.

So the candidate set cannot be derived from the mode alone. This module turns
the request's preset marker (``config.preset``, with the legacy string
``config.scope`` accepted for older clients) into a *family* — the named
question set — and only falls back to the mode when the request carries no
review preset at all. Every entry point (practice start, review queue start,
preview, exam) goes through the same function, so preview and creation can
never disagree about which questions are in play.

A family is not a mode: a ``weak`` family with mode ``PRACTICE`` is a legal and
expected combination (BR-238). Unknown preset values deliberately fall through
to the mode, and an unknown mode falls through to the whole bank — but the
empty-set refusal is keyed on the *family*, so an empty review set is refused
instead of silently widening to the bank.
"""

from backend.app.domain.learning.session_mode import normalize_mode

# Preset spellings that name a review candidate set. ``killed`` is the UI view
# name; ``elimination`` is the engine's mode name, accepted as a preset too.
REVIEW_PRESETS: dict[str, str] = {
    "due": "due",
    "mistakes": "mistakes",
    "weak": "weak",
    "killed": "killed",
    "elimination": "killed",
}

# Modes whose candidate set is fixed regardless of preset. EXAM and PRACTICE
# draw from the whole bank.
MODE_FAMILIES: dict[str, str] = {
    "FSRS": "due",
    "MISTAKE": "mistakes",
    "ELIMINATION": "killed",
}

# The preset marker stored on a session that was not started from a review
# view. It is part of the canonical session config, not a business rule.
DEFAULT_PRESET_BY_FAMILY: dict[str, str] = {
    "due": "due",
    "mistakes": "mistakes",
    "weak": "weak",
    "killed": "killed",
    "all": "all",
}


def explicit_preset(config: dict | None) -> str | None:
    """The preset marker a client sent, if any.

    ``preset`` is the current spelling; ``scope`` carried the same value as a
    string before the config was normalised, and older clients still send it
    that way. A ``scope`` that is already the canonical dict is not a preset.
    """
    raw = config if isinstance(config, dict) else {}
    for key in ("preset", "scope"):
        value = raw.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip().lower()
    return None


def candidate_family(mode, config: dict | None) -> str:
    """The named candidate set this request draws from.

    An explicit review preset wins over the mode, because the preset is the
    learner's chosen view and the mode is only how it is practised. A
    non-review preset (``custom`` / ``today`` / ``recite`` …) defers to the
    mode, so an ``FSRS`` request can never silently become whole-bank practice.
    """
    preset = explicit_preset(config)
    if preset in REVIEW_PRESETS:
        return REVIEW_PRESETS[preset]
    return MODE_FAMILIES.get(normalize_mode(mode), "all")


def canonical_preset(mode, config: dict | None) -> str:
    """The preset marker stored on the session's canonical config."""
    preset = explicit_preset(config)
    if preset:
        return REVIEW_PRESETS.get(preset, preset)
    return DEFAULT_PRESET_BY_FAMILY[candidate_family(mode, config)]
