from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ExamBlueprint:
    profile_id: str
    version_number: int
    sections: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"profile_id": self.profile_id, "version_number": self.version_number, "sections": self.sections}


def select_questions_by_blueprint(
    candidate_questions: list[dict],
    blueprint: dict,
    total_questions: int = 0,
) -> list[dict]:
    """Selects questions from candidate_questions based on blueprint sections and filters.

    Sections can define:
    - type: question type (SINGLE, MULTI, JUDGE, ESSAY)
    - count: number of questions to pick for this section
    - points: full mark of each question in this section (default 1)
    - tags: list of tags or tag string to match
    - chapter_id: chapter identifier
    - difficulty: target difficulty (1-5)

    A blueprint is a contract: if the bank cannot fill a quota, assembly fails
    explicitly instead of silently changing the type mix or per-question marks.
    """
    sections = blueprint.get("sections")
    if not sections:
        return candidate_questions[:total_questions] if total_questions > 0 else candidate_questions

    requested_total = int(total_questions or 0)
    selected: list[dict] = []
    selected_ids = set()

    for sec in sections:
        if requested_total > 0 and len(selected) >= requested_total:
            break
        sec_type = sec.get("type")
        sec_tags = sec.get("tags")
        if isinstance(sec_tags, str):
            sec_tags = [sec_tags]
        sec_chapter = sec.get("chapter_id")
        sec_difficulty = sec.get("difficulty")
        sec_count = int(sec.get("count") or 0)
        try:
            sec_points = max(0.0, float(sec.get("points", 1) or 0))
        except (TypeError, ValueError):
            sec_points = 1.0
        if sec_count <= 0:
            continue
        if requested_total > 0:
            sec_count = min(sec_count, requested_total - len(selected))

        matches = []
        for q in candidate_questions:
            if q["id"] in selected_ids:
                continue
            if sec_type and q.get("type") != sec_type:
                continue
            if sec_chapter and q.get("chapter_id") != sec_chapter:
                continue
            if sec_tags:
                q_tags = q.get("tags") or []
                if not any(t in q_tags for t in sec_tags):
                    continue
            if sec_difficulty is not None and q.get("difficulty") != sec_difficulty:
                continue
            matches.append(q)

        picked = matches[:sec_count]
        for p in picked:
            selected.append({**p, "points": sec_points})
            selected_ids.add(p["id"])

    section_total = sum(int(s.get("count") or 0) for s in sections)
    target_total = min(requested_total, section_total) if requested_total > 0 else section_total
    if target_total > len(selected):
        raise ValueError(
            f"蓝图题目配比不足：按题型/章节/标签需要 {target_total} 道，题库实际仅匹配到 {len(selected)} 道；"
            "请补充题目或调整蓝图配额，系统不会静默改变题型配比与分值"
        )

    return selected
