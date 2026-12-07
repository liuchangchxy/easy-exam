"""Evidence eligibility: does a session's outcome belong in personal learning state?

The policy frozen when the session started decides this. It is read, never
re-derived from a blueprint that may have been edited since:

1. an explicit ``record_mistakes`` in the session's own config snapshot wins;
2. otherwise an exam falls back to the immutable blueprint row its session
   pinned at start (``practice_sessions.blueprint_id``), which is versioned and
   never updated in place;
3. a missing/unreadable blueprint, an unknown session mode, or a missing session
   is *undeterminable* and therefore does not participate — fail closed instead
   of assuming the learner opted in;
4. ordinary practice (and an exam without a profile) records by default.
"""
import json
from typing import Any, Callable, Optional, Tuple

BlueprintLookup = Callable[[str], Optional[dict]]


def _loads(raw: Any) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        value = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def resolve_recording_policy(
    mode: Any,
    config_json: Any,
    blueprint_id: Any = None,
    blueprint_lookup: Optional[BlueprintLookup] = None,
) -> Tuple[bool, str]:
    """Return ``(records, reason)`` for one session's learning evidence."""
    config = _loads(config_json)
    if "record_mistakes" in config:
        return bool(config["record_mistakes"]), "session_config"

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
            blueprint = _loads(blueprint)
            if "record_mistakes" in blueprint:
                return bool(blueprint["record_mistakes"]), "blueprint_snapshot"
        return True, "exam_default"

    return True, "practice_default"
