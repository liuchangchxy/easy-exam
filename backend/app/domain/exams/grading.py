"""Exam scoring rules applied only when a mock exam is submitted.

A blueprint section may carry ``points`` (the full mark of one question in that
section).  When it does not, every question is worth 1 point, which keeps the
original behaviour byte-for-byte for existing profiles.  Partial credit is
``score_ratio × points``.  Negative marking applies only to an incorrect
answer, and ``floor_zero`` (off by default) clamps the paper score at zero.
"""


def _points_for(item: dict, points_by_question: dict | None) -> float:
    if points_by_question and item.get("question_id") in points_by_question:
        try:
            return max(0.0, float(points_by_question[item["question_id"]]))
        except (TypeError, ValueError):
            return 1.0
    try:
        return max(0.0, float(item.get("points", 1) or 0))
    except (TypeError, ValueError):
        return 1.0


def grade_report(
    attempts: list[dict],
    blueprint: dict | None = None,
    points_by_question: dict | None = None,
) -> dict:
    """Return the paper score together with the raw (pre-clamp) score.

    ``score`` is the number shown to the learner and written to history.
    ``raw_score`` keeps the unclamped value so a report can explain a negative
    paper without recomputing it.
    """
    blueprint = blueprint or {}
    negative_mark = float(blueprint.get("negative_mark", 0) or 0)
    floor_zero = bool(blueprint.get("floor_zero", False))

    raw = 0.0
    incorrect = 0
    for item in attempts:
        raw += float(item.get("score_ratio") or 0) * _points_for(item, points_by_question)
        if item.get("correctness") == "INCORRECT":
            incorrect += 1
    raw -= incorrect * negative_mark
    raw = round(raw, 2)
    score = round(max(0.0, raw), 2) if floor_zero else raw
    return {"score": score, "raw_score": raw}
