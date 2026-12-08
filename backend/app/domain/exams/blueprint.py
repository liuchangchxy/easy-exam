"""Blueprint assembly (BR-309 / BR-310).

A blueprint is a contract: it declares per-section type/count/tags/chapter/
difficulty, and each question carries the section's points. The candidate set
has already been narrowed by the learner's scope (chapter/tag/type/difficulty)
before this function runs — scope is a real restriction and must never be
silently widened or silently trimmed by the blueprint.

A shortfall falls back by default (BR-310), but the fallback is never silent:
the result reports, per section, how many questions were requested, how many
matched, how many were borrowed from the remaining candidates, and why. Only an
explicit ``allow_fallback: false`` refuses to start.
"""

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ExamBlueprint:
    profile_id: str
    version_number: int
    sections: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"profile_id": self.profile_id, "version_number": self.version_number, "sections": self.sections}


class BlueprintShortfallError(ValueError):
    """An explicit ``allow_fallback: false`` with an unfillable section."""


def _tag_list(value) -> list[str]:
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    if isinstance(value, (list, tuple, set)):
        return [str(item).strip() for item in value if str(item).strip()]
    return []


def _points_for(section: dict) -> float:
    try:
        value = float(section.get("points"))
    except (TypeError, ValueError):
        return 1.0
    return value if value > 0 else 1.0


def assemble_by_blueprint(
    candidate_questions: list[dict],
    blueprint: dict,
    total_questions: int = 0,
) -> dict:
    """Resolve a blueprint against a scoped candidate set.

    Returns ``{"selected", "sections", "fallback_count", "fallback_reasons",
    "requested_total"}``. ``selected`` items are frozen copies carrying the
    section's points and grading rules, so the session snapshot can retain
    everything the later report needs even after the source question changes.
    """
    sections = blueprint.get("sections") or []
    requested_total = int(total_questions or 0)
    global_negative = float(blueprint.get("negative_mark", 0) or 0)
    global_floor = bool(blueprint.get("floor_zero", False))
    if not sections:
        selected = candidate_questions[:requested_total] if requested_total > 0 else candidate_questions
        return {
            # Even a section-less blueprint (only a scoring rule, e.g. a global
            # negative mark) freezes that rule onto every paper row, so the
            # report is rebuilt from the snapshot alone.
            "selected": [
                {
                    **item,
                    "points": float(item.get("points") or 1),
                    "negative_mark": global_negative,
                    "floor_zero": global_floor,
                    "fallback": False,
                    "fallback_reason": None,
                }
                for item in selected
            ],
            "sections": [],
            "fallback_count": 0,
            "fallback_reasons": [],
            "requested_total": requested_total,
        }

    target_total = requested_total if requested_total > 0 else sum(int(s.get("count") or 0) for s in sections)
    allow_fallback = bool(blueprint.get("allow_fallback", True))

    selected: list[dict] = []
    selected_ids: set[str] = set()
    section_reports: list[dict] = []
    fallback_reasons: list[str] = []

    for index, section in enumerate(sections):
        reported_count = int(section.get("count") or 0)
        if reported_count <= 0:
            continue
        budget = reported_count
        if requested_total > 0:
            budget = min(budget, max(0, requested_total - len(selected)))
        if budget <= 0:
            section_reports.append({
                "index": index,
                "name": section.get("name") or section.get("type") or "",
                "type": section.get("type"),
                "requested": reported_count,
                "matched": 0,
                "fallback": 0,
                "reason": "总题量已满足，本节未取题",
            })
            continue

        wanted_tags = _tag_list(section.get("tags"))
        wanted_type = section.get("type")
        wanted_chapter = section.get("chapter_id")
        wanted_difficulty = section.get("difficulty")
        matches = []
        for question in candidate_questions:
            if question["id"] in selected_ids:
                continue
            if wanted_type and question.get("type") != wanted_type:
                continue
            if wanted_chapter and question.get("chapter_id") != wanted_chapter:
                continue
            if wanted_tags:
                owned = set(question.get("tags") or [])
                if not (owned & set(wanted_tags)):
                    continue
            if wanted_difficulty is not None and question.get("difficulty") != wanted_difficulty:
                continue
            matches.append(question)

        picked = matches[:budget]
        for question in picked:
            selected.append(_freeze(question, index, section, global_negative, global_floor, fallback=False, reason=None))
            selected_ids.add(question["id"])

        fallback_count = 0
        reason = None
        if len(picked) < budget:
            shortfall = budget - len(picked)
            if not allow_fallback:
                raise BlueprintShortfallError(
                    f"蓝图题目配比不足: 第 {index + 1} 节（{section.get('name') or wanted_type or '未命名'}）"
                    f"期望 {budget} 道，实际仅匹配到 {len(picked)} 道；"
                    "系统不会静默改变题型配比与分值"
                )
            for question in candidate_questions:
                if len(picked) + fallback_count >= budget:
                    break
                if question["id"] in selected_ids:
                    continue
                selected.append(_freeze(question, index, section, global_negative, global_floor, fallback=True,
                                        reason="题库匹配不足，从剩余候选补齐"))
                selected_ids.add(question["id"])
                fallback_count += 1
            reason = f"匹配不足 {shortfall} 道，已从剩余候选补齐 {fallback_count} 道"
            fallback_reasons.append(reason)

        section_reports.append({
            "index": index,
            "name": section.get("name") or section.get("type") or "",
            "type": section.get("type"),
            "points": _points_for(section),
            "requested": reported_count,
            "matched": len(picked),
            "fallback": fallback_count,
            "reason": reason,
        })

    # The requested total is a cap, not a promise: if the bank cannot supply
    # the remaining questions, the paper is shorter and every shortfall is
    # already disclosed above. Never widen beyond the scoped candidates.
    return {
        "selected": selected,
        "sections": section_reports,
        "fallback_count": sum(item["fallback"] for item in section_reports),
        "fallback_reasons": fallback_reasons,
        "requested_total": target_total,
    }


def _freeze(
    question: dict,
    section_index: int,
    section: dict,
    global_negative: float,
    global_floor: bool,
    *,
    fallback: bool,
    reason: str | None,
) -> dict:
    """A frozen copy with the grading metadata the report will need."""
    negative = section.get("negative_mark", global_negative)
    try:
        negative = float(negative or 0)
    except (TypeError, ValueError):
        negative = global_negative
    floor_zero = section.get("floor_zero", global_floor)
    return {
        **question,
        "points": _points_for(section),
        "section_index": section_index,
        "section_name": section.get("name") or section.get("type") or "",
        "negative_mark": negative,
        "floor_zero": bool(floor_zero),
        "fallback": fallback,
        "fallback_reason": reason,
    }


# Backwards-compatible name: callers that only need the selected questions.
def select_questions_by_blueprint(
    candidate_questions: list[dict],
    blueprint: dict,
    total_questions: int = 0,
) -> list[dict]:
    return assemble_by_blueprint(candidate_questions, blueprint, total_questions)["selected"]
