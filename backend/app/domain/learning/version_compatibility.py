"""Decide whether a historical attempt may be re-scored under a newer version.

Re-interpreting history is only truthful when the question's meaning and the
identity of its options are provably unchanged. This module makes that decision
once, from the attempt's own bound QuestionVersion and the version the refresh
targets, so every caller shares the same rule set:

- the historical version must exist;
- both sides must be objectively scored (subjective answers were never graded);
- the type must be identical (no SINGLE <-> MULTI, objective <-> subjective);
- the stem must be identical after whitespace normalisation;
- every historical option must map to exactly one current option with the same
  content, injectively (key reuse with different content is a replacement);
- a historical answer token that cannot be mapped is ambiguous, never guessed.

Anything else is reported as incompatible evidence. Nothing here judges meaning
with AI or heuristics beyond exact identity.
"""
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

# P4 I3 (DOMAIN-CONTRACT 129-130): FILL belongs to the subjective family, so a
# fill-in attempt is ungraded and can never be re-scored by an answer change.
SUBJECTIVE_TYPES = frozenset({"FILL", "ESSAY", "SHORT_ANSWER", "SUBJECTIVE"})


@dataclass(frozen=True)
class CompatibilityDecision:
    compatible: bool
    reason: Optional[str]
    key_map: Dict[str, str] = field(default_factory=dict)


def _norm_text(value: Any) -> str:
    return " ".join(str(value if value is not None else "").split())


def _option_content(option: Dict[str, Any]) -> str:
    if "content" in option and option.get("content") is not None:
        return _norm_text(option.get("content"))
    return _norm_text(option.get("text"))


def _option_map(options: Any) -> Dict[str, str]:
    result: Dict[str, str] = {}
    if not isinstance(options, list):
        return result
    for option in options:
        if not isinstance(option, dict):
            continue
        key = str(option.get("key") or "").strip()
        if not key or key in result:
            continue
        result[key] = _option_content(option)
    return result


def _build_key_map(historical_options: Any, current_options: Any) -> Tuple[Dict[str, str], Optional[str]]:
    """Map historical option keys to current keys, or explain why it cannot be done."""
    historical = _option_map(historical_options)
    current = _option_map(current_options)
    if not historical:
        # Free-text types carry no option identity; a same-type comparison is safe.
        return {}, None
    if set(historical) == set(current) and all(historical[key] == current[key] for key in historical):
        return {key: key for key in historical}, None

    by_content: Dict[str, List[str]] = {}
    for key, content in current.items():
        by_content.setdefault(content, []).append(key)
    mapping: Dict[str, str] = {}
    used: set[str] = set()
    for hist_key, content in historical.items():
        candidates = [key for key in by_content.get(content, []) if key not in used]
        if len(candidates) != 1:
            # No match (option replaced) or several identical matches (identity
            # ambiguous). Neither can be resolved without guessing.
            return {}, "options_changed"
        mapping[hist_key] = candidates[0]
        used.add(candidates[0])
    return mapping, None


def assess_scoring_compatibility(
    historical: Optional[Dict[str, Any]],
    current: Dict[str, Any],
    history_provenance: Optional[str] = None,
) -> CompatibilityDecision:
    """Decide whether ``historical`` may be re-scored under ``current``."""
    if not historical:
        return CompatibilityDecision(False, "missing_historical_version")
    if history_provenance == "legacy_regrade_suspect":
        # The retired regrade path may already have rewritten this row, so its
        # stored answer/correctness is not trustworthy historical evidence.
        return CompatibilityDecision(False, "historical_evidence_untrusted")

    hist_type = str(historical.get("type") or "").strip().upper()
    curr_type = str(current.get("type") or "").strip().upper()
    if not hist_type or not curr_type:
        return CompatibilityDecision(False, "missing_question_type")
    if hist_type in SUBJECTIVE_TYPES or curr_type in SUBJECTIVE_TYPES:
        return CompatibilityDecision(False, "subjective_attempt")
    if hist_type != curr_type:
        return CompatibilityDecision(False, "type_changed")
    if _norm_text(historical.get("stem")) != _norm_text(current.get("stem")):
        return CompatibilityDecision(False, "stem_changed")

    key_map, reason = _build_key_map(historical.get("options"), current.get("options"))
    if reason:
        return CompatibilityDecision(False, reason)
    return CompatibilityDecision(True, None, key_map)


def _tokens(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, (list, tuple, set)):
        result: List[str] = []
        for item in value:
            result.extend(_tokens(item))
        return result
    return [char for char in str(value).strip().upper() if char.isalnum()]


def _judge(value: Any) -> Optional[str]:
    text = str(value if value is not None else "").strip().upper()
    if text in {"TRUE", "1", "正确", "对", "YES", "Y", "T"}:
        return "T"
    if text in {"FALSE", "0", "错误", "错", "NO", "N", "F"}:
        return "F"
    return None


def _translate(
    question_type: str,
    user_answer: Any,
    key_map: Dict[str, str],
    current_options: Any,
) -> Tuple[bool, Any]:
    type_name = str(question_type or "").strip().upper()
    lookup = {str(key).strip().upper(): target for key, target in key_map.items()}

    if type_name == "MULTI":
        tokens = _tokens(user_answer)
        mapped: List[str] = []
        for token in tokens:
            target = lookup.get(token)
            if target is None:
                return False, None
            mapped.append(target)
        return True, ",".join(sorted(set(mapped)))

    if type_name == "JUDGE":
        judged = _judge(user_answer)
        if judged is None:
            # An empty/ambiguous judgement stays unanswered rather than guessed.
            return (True, user_answer) if not str(user_answer or "").strip() else (False, None)
        return True, judged

    text = str(user_answer).strip() if user_answer is not None else ""
    if not text:
        return True, user_answer
    target = lookup.get(text.upper())
    if target is not None:
        return True, target
    # Some historical payloads stored the option's text rather than its key.
    for option in current_options if isinstance(current_options, list) else []:
        if not isinstance(option, dict):
            continue
        if _norm_text(option.get("content") if option.get("content") is not None else option.get("text")) == _norm_text(text):
            return True, str(option.get("key") or "")
    return False, None


def reinterpret_attempt(
    historical: Optional[Dict[str, Any]],
    current: Dict[str, Any],
    user_answer: Any,
    history_provenance: Optional[str] = None,
) -> Tuple[bool, Optional[str], Any]:
    """Return ``(ok, reason, translated_answer)`` for one historical attempt."""
    decision = assess_scoring_compatibility(historical, current, history_provenance)
    if not decision.compatible:
        return False, decision.reason, None
    ok, translated = _translate(
        str(current.get("type") or ""),
        user_answer,
        decision.key_map,
        current.get("options"),
    )
    if not ok:
        return False, "ambiguous_historical_answer", None
    return True, None, translated
