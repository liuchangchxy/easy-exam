"""Pure rules for a practice scope (P4 §17.3 / §17.4).

A scope is the intersection of what the learner chose in the configurator:
the bank set, chapters (including descendants), tags, question-type families
and difficulty bands.  The selection engine already owns ordering and
priority (BR-234); this module only decides whether one candidate belongs in
the requested scope, so it stays testable without a database.

Everything fails closed: an unknown filter value that matches nothing must
produce an empty paper (the caller refuses with a real message) rather than
silently widening the scope to the whole bank.
"""

from typing import Any, Iterable

# Type families. ``subjective`` covers every free-text question; a family
# filter matches by membership instead of exact equality, so a stored legacy
# ``subjective`` type still answers to the ``ESSAY`` filter.
TYPE_FAMILIES: dict[str, set[str]] = {
    "objective": {"SINGLE", "MULTI", "JUDGE"},
    "subjective": {"FILL", "ESSAY", "SHORT_ANSWER", "SUBJECTIVE"},
}

TYPE_ALIASES: dict[str, str] = {
    "MULTIPLE": "MULTI",
    "MULTIPLE_CHOICE": "MULTI",
    "TRUE_FALSE": "JUDGE",
    "BLANK": "FILL",
    "FILL_BLANK": "FILL",
    "SHORTANSWER": "SHORT_ANSWER",
    "QA": "ESSAY",
}

SCOPE_KEYS = ("chapter_ids", "tag_ids", "types", "difficulties")


def _clean_str_list(value) -> list[str]:
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, (list, tuple, set)):
        return []
    seen: list[str] = []
    for item in value:
        text = str(item or "").strip()
        if text and text not in seen:
            seen.append(text)
    return seen


def _clean_int_list(value) -> list[int]:
    if isinstance(value, (int, float, str)) and not isinstance(value, bool):
        value = [value]
    if not isinstance(value, (list, tuple, set)):
        return []
    out: list[int] = []
    for item in value:
        try:
            number = int(item)
        except (TypeError, ValueError):
            continue
        if number not in out:
            out.append(number)
    return out


def normalize_scope(config: dict | None) -> dict:
    """Extract the scope filters a client may have sent with a session."""
    raw = config if isinstance(config, dict) else {}
    return {
        "chapter_ids": _clean_str_list(raw.get("chapter_ids")),
        "tag_ids": _clean_str_list(raw.get("tag_ids")),
        # Accept the singular spelling older clients used in the configurator.
        "types": [t.upper() for t in _clean_str_list(raw.get("types") or raw.get("type"))],
        "difficulties": _clean_int_list(raw.get("difficulties") or raw.get("difficulty")),
    }


def has_scope(scope: dict | None) -> bool:
    if not isinstance(scope, dict):
        return False
    return any(scope.get(key) for key in SCOPE_KEYS)


def expand_chapters(chapters: Iterable[dict], selected_ids: Iterable[str]) -> set[str]:
    """A chapter selection includes every descendant chapter.

    Chapter filter is not an exact id match: picking "临边防护" must also pick
    its sub-chapters, otherwise the visible parent reads as an empty scope.
    """
    selected = set(_clean_str_list(selected_ids))
    if not selected:
        return set()
    children: dict[str, list[str]] = {}
    for chapter in chapters or []:
        parent = chapter.get("parent_id")
        if parent:
            children.setdefault(str(parent), []).append(str(chapter.get("id")))
    expanded = set(selected)
    stack = list(selected)
    while stack:
        current = stack.pop()
        for child in children.get(current, []):
            if child not in expanded:
                expanded.add(child)
                stack.append(child)
    return expanded


def normalize_type(value) -> str:
    text = str(value or "").strip().upper()
    return TYPE_ALIASES.get(text, text)


def matches_type_filter(question: dict, filters: Iterable[str]) -> bool:
    """Family-aware type match (P4 §17.4).

    ``subjective`` matches fill/essay/legacy subjective; ``SINGLE``/``MULTI``/
    ``JUDGE`` match only themselves so an objective filter never drags in a
    free-text question.
    """
    wanted = [normalize_type(item) for item in (filters or [])]
    if not wanted:
        return True
    actual = normalize_type(question.get("type"))
    for item in wanted:
        if item == actual:
            return True
        family = TYPE_FAMILIES.get(item.lower())
        if family and actual in family:
            return True
    return False


def matches_difficulty(question: dict, difficulties: Iterable[int]) -> bool:
    wanted = list(difficulties or [])
    if not wanted:
        return True
    try:
        actual = int(question.get("difficulty") or 0)
    except (TypeError, ValueError):
        actual = 0
    return actual in wanted


def question_in_scope(
    question: dict,
    scope: dict | None,
    expanded_chapters: set[str] | None = None,
    tag_ids: set[str] | None = None,
) -> bool:
    """Whether one candidate question belongs in the requested scope.

    ``expanded_chapters`` and ``tag_ids`` are the per-question lookups the
    repository already joined in; passing them in keeps this function pure.
    """
    if not has_scope(scope):
        return True
    scope = scope or {}
    chapters = scope.get("chapter_ids") or []
    if chapters:
        allowed = expanded_chapters if expanded_chapters is not None else set(chapters)
        if str(question.get("chapter_id") or "") not in allowed:
            return False
    tags = scope.get("tag_ids") or []
    if tags:
        owned = tag_ids if tag_ids is not None else set(question.get("tags") or [])
        if not (set(tags) & set(owned)):
            return False
    if not matches_type_filter(question, scope.get("types") or []):
        return False
    if not matches_difficulty(question, scope.get("difficulties") or []):
        return False
    return True


def describe_scope(scope: dict | None) -> dict[str, Any]:
    """Small, serialisable echo of the scope for the session report."""
    scope = scope or {}
    return {
        "chapter_ids": scope.get("chapter_ids") or [],
        "tag_ids": scope.get("tag_ids") or [],
        "types": scope.get("types") or [],
        "difficulties": scope.get("difficulties") or [],
    }
