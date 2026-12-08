"""Mock-exam scoring rules (BR-304 / BR-313 / BR-313.1).

Called once at finalisation with the paper's *final* answers:

- each question is worth its section's ``points`` (default 1);
- partial credit is ``score_ratio * points``;
- a negative mark is deducted only for an objectively wrong answer — never for
  an unanswered question and never for an ungraded subjective answer;
- ``floor_zero`` clamps the total at zero (the switch is per blueprint/section);
- the objective full score includes unanswered questions (BR-313.1), while an
  answered-objective accuracy is computed by the caller from answered rows.

The function is pure so the report can be rebuilt from stored facts.
"""

from __future__ import annotations

from typing import Any


def _points(row: dict) -> float:
    try:
        value = float(row.get("points") if row.get("points") is not None else 1.0)
    except (TypeError, ValueError):
        return 1.0
    return value if value > 0 else 1.0


def grade_report(
    scored_questions: list[dict],
    blueprint: dict | None = None,
) -> dict[str, Any]:
    """Return the exam's score block.

    ``scored_questions`` rows carry ``points``, ``score_ratio``, ``correctness``
    (or ``UNANSWERED``/``UNGRADED``), ``is_objective``, ``negative_mark`` and
    ``floor_zero``.
    """
    blueprint = blueprint or {}
    global_negative = float(blueprint.get("negative_mark", 0) or 0)
    global_floor = bool(blueprint.get("floor_zero", False))

    raw_score = 0.0
    deducted = 0.0
    objective_full = 0.0
    paper_full = 0.0
    apply_floor = global_floor

    for row in scored_questions:
        points = _points(row)
        paper_full += points
        is_objective = bool(row.get("is_objective", True))
        if not is_objective:
            # A subjective question keeps its points in the paper total but can
            # never contribute to the objective numerator/denominator.
            continue
        objective_full += points
        raw_score += float(row.get("score_ratio") or 0) * points
        if str(row.get("correctness") or "").upper() == "INCORRECT":
            try:
                negative = float(row.get("negative_mark", global_negative) or 0)
            except (TypeError, ValueError):
                negative = global_negative
            deducted += negative
        if row.get("floor_zero"):
            apply_floor = True

    score = raw_score - deducted
    if apply_floor:
        score = max(0.0, score)
    return {
        "score": round(score, 2),
        "raw_score": round(raw_score, 2),
        "deducted": round(deducted, 2),
        "objective_full_score": round(objective_full, 2),
        "paper_full_score": round(paper_full, 2),
        "negative_mark": global_negative,
        "floor_zero": apply_floor,
    }
