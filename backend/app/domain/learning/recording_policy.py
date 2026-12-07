"""Evidence eligibility: does a session's outcome belong in personal learning state?

The policy frozen when the session started decides this. It is read, never
re-derived from a blueprint that may have been edited since:

1. an explicit ``record_mistakes`` in the session's own config snapshot wins;
2. otherwise an exam falls back to the immutable blueprint row its session
   pinned at start (``practice_sessions.blueprint_id``), which is versioned and
   never updated in place;
3. a missing/unreadable blueprint, an unreadable config snapshot, a non-boolean
   opt-out, an unknown session mode, or a missing session is *undeterminable*
   and therefore does not participate — fail closed instead of assuming the
   learner opted in;
4. the known practice modes (and an exam without a profile) record by default.

Fail-closed is deliberate: silently treating an undeterminable session as
opted-in would let a learner's private study state absorb evidence they never
agreed to record.
"""
import json
from typing import Any, Callable, Optional, Tuple

BlueprintLookup = Callable[[str], Optional[dict]]

# Modes whose default is to record. Anything else with no explicit flag is an
# unknown mode: a typo must not silently opt the learner in. ``ALL`` is the
# legacy alias for an unscoped practice session and is still accepted by the
# session API, so it keeps the practice default.
_DEFAULT_RECORDING_MODES = frozenset({"PRACTICE", "ALL", "ELIMINATION", "MISTAKE", "FSRS"})

_TRUE_WORDS = frozenset({"true", "1", "yes"})
_FALSE_WORDS = frozenset({"false", "0", "no"})

# Reasons that carry a definite decision: either the learner/session said
# something, or a known mode's default applies. Every other reason means the
# policy could not be determined, and callers must treat the evidence as
# incomplete rather than as an explicit opt-out — filtering unknown evidence
# out and recomputing the rest would make an incomplete sequence look complete.
_DETERMINATE_REASONS = frozenset({
    "session_config",
    "blueprint_snapshot",
    "exam_default",
    "practice_default",
})


def _loads(raw: Any) -> Optional[dict]:
    """Parse a config snapshot; ``None`` means unreadable, ``{}`` means empty.

    The distinction matters: an empty snapshot has no opinion and falls through
    to the mode default, while a corrupt one must never look like a default-on.
    """
    if isinstance(raw, dict):
        return raw
    if raw is None:
        return {}
    if isinstance(raw, str) and not raw.strip():
        return {}
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def _record_flag(config: dict) -> Tuple[Optional[bool], bool]:
    """Read the explicit flag as ``(value, invalid)``.

    ``(None, False)`` means the config recorded no opinion. A *present* but
    uninterpretable value is invalid and must fail closed: dropping it would
    fall through to the mode default, which is exactly the "corrupt opt-out
    becomes opt-in" failure (``bool("false")`` is ``True``). The literal word
    spellings are accepted because a hand-written config may carry them.
    """
    if "record_mistakes" not in config:
        return None, False
    value = config["record_mistakes"]
    if isinstance(value, bool):
        return value, False
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in _TRUE_WORDS:
            return True, False
        if lowered in _FALSE_WORDS:
            return False, False
    return False, True


def resolve_recording_policy(
    mode: Any,
    config_json: Any,
    blueprint_id: Any = None,
    blueprint_lookup: Optional[BlueprintLookup] = None,
) -> Tuple[bool, str]:
    """Return ``(records, reason)`` for one session's learning evidence."""
    config = _loads(config_json)
    if config is None:
        return False, "unreadable_session_config"
    flag, invalid = _record_flag(config)
    if invalid:
        return False, "invalid_session_config"
    if flag is not None:
        return flag, "session_config"

    mode_name = str(mode or "").strip().upper()
    if not mode_name:
        return False, "unknown_session_mode"

    if mode_name == "EXAM":
        if blueprint_id:
            if blueprint_lookup is None:
                return False, "blueprint_unavailable"
            blueprint = blueprint_lookup(blueprint_id)
            if blueprint is None:
                return False, "blueprint_missing"
            parsed = _loads(blueprint)
            if parsed is None:
                return False, "blueprint_unreadable"
            blueprint_flag, blueprint_invalid = _record_flag(parsed)
            if blueprint_invalid:
                return False, "invalid_blueprint_config"
            if blueprint_flag is not None:
                return blueprint_flag, "blueprint_snapshot"
        return True, "exam_default"

    if mode_name in _DEFAULT_RECORDING_MODES:
        return True, "practice_default"
    return False, "unknown_session_mode"


def recording_policy_is_determinate(reason: Any) -> bool:
    """Whether a policy reason is a definite decision rather than a failure.

    ``False`` with a determinate reason is a real opt-out: the evidence never
    entered the learning domain, so excluding it is faithful. A ``False`` with
    an undeterminable reason is not a decision at all — callers must leave the
    learner's state untouched and refuse to replay, never silently drop the row.
    """
    return reason in _DETERMINATE_REASONS
