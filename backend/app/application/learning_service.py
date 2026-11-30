from backend.app.domain.learning.recommendation import build_recommendations, rank_recommendation
from backend.app.domain.learning.study_plan import build_study_plan


class LearningService:
    def __init__(self, practices):
        self.practices = practices

    def summary(self, user_id: str) -> dict:
        return self.practices.summary(user_id)

    def trends(self, user_id: str, bank_id: str | None = None, window_days: int = 14) -> dict:
        return self.practices.trends(user_id, bank_id, window_days)

    def recommendations(
        self,
        user_id: str,
        bank_id: str | None = None,
        limit: int = 20,
        include_new: bool = True,
        include_weak: bool = True,
        include_due: bool = True,
        question_type: str | None = None,
        difficulty: int | None = None,
        chapter: str | None = None,
        new_ratio: float | None = None,
    ) -> list[dict]:
        return build_recommendations(
            self.practices.recommendation_candidates(user_id, bank_id, question_type),
            limit=limit,
            include_new=include_new,
            include_weak=include_weak,
            include_due=include_due,
            difficulty=difficulty,
            chapter=chapter,
            new_ratio=new_ratio,
        )

    def study_plan(
        self,
        user_id: str,
        bank_id: str | None,
        minutes_per_day: int = 30,
        days: int = 7,
        difficulty: int | None = None,
        chapter: str | None = None,
        new_ratio: float | None = None,
        questions_per_day: int | None = None,
    ) -> dict:
        if questions_per_day is not None and int(questions_per_day) > 0:
            limit = min(10000, max(1, int(questions_per_day) * days))
        else:
            limit = min(10000, max(1, (minutes_per_day // 2) * days))
        records = self.practices.recommendation_candidates(user_id, bank_id)
        recommendations = build_recommendations(
            records,
            limit=limit,
            difficulty=difficulty,
            chapter=chapter,
            new_ratio=new_ratio,
        )
        return build_study_plan(
            recommendations,
            minutes_per_day=minutes_per_day,
            days=days,
            questions_per_day=questions_per_day,
        )

    def today_queue(
        self,
        user_id: str,
        bank_id: str | None = None,
        minutes: int = 30,
        new_limit: int = 20,
        question_type: str | None = None,
    ) -> dict:
        """The deduplicated "today" queue.

        One question appears once even if it is due, weak and previously wrong.
        The queue ranks mistakes/weak first, then due cards, then new material,
        then consolidation. The daily budget and the new-question limit only
        trim this recommendation list; the review page always exposes the full
        due set.
        """
        minutes = max(5, min(int(minutes), 600))
        new_limit = max(0, min(int(new_limit), 500))
        candidates = self.practices.recommendation_candidates(user_id, bank_id, question_type)

        ranked = [rank_recommendation(record) for record in candidates]
        ranked.sort(key=lambda item: (-item["priority"], item.get("last_attempt_at") or "", item["question_id"]))

        deduped: dict[str, dict] = {}
        for item in ranked:
            qid = item["question_id"]
            if qid not in deduped:
                deduped[qid] = item
        ordered = list(deduped.values())

        new_done_today = self.practices.new_questions_attempted_today(user_id, bank_id)
        effective_new_limit = max(0, new_limit - new_done_today)
        new_kept = 0
        filtered: list[dict] = []
        for item in ordered:
            if item["category"] == "NEW":
                if new_kept >= effective_new_limit:
                    continue
                new_kept += 1
            filtered.append(item)

        counts = {"due": 0, "weak": 0, "mistake": 0, "new": 0, "consolidate": 0}
        for item in filtered:
            category = item["category"]
            if category == "NEW":
                counts["new"] += 1
            elif category == "CONSOLIDATE":
                counts["consolidate"] += 1
            elif item.get("is_weak_flagged") or item.get("reason") == "标记薄弱":
                counts["weak"] += 1
            elif item.get("is_due"):
                counts["due"] += 1
            else:
                counts["mistake"] += 1

        seconds_per_question = self.practices.average_attempt_seconds(user_id, bank_id)
        capacity = max(1, (minutes * 60) // seconds_per_question)
        kept = filtered[:capacity]
        estimated = round(len(kept) * seconds_per_question / 60)
        items = [
            {
                "question_id": item["question_id"],
                "bank_id": item["bank_id"],
                "stem": item.get("stem"),
                "type": item.get("type"),
                "tags": item.get("tags") or [],
                "difficulty": item.get("difficulty"),
                "reason": item.get("reason"),
                "category": item.get("category"),
                "priority": item.get("priority"),
                "is_due": bool(item.get("is_due")),
                "is_weak": bool(item.get("is_weak_flagged")),
                "estimated_minutes": round(seconds_per_question / 60, 1),
            }
            for item in kept
        ]
        return {
            "bank_id": bank_id,
            "budget_minutes": minutes,
            "new_limit": new_limit,
            "new_done_today": new_done_today,
            "effective_new_limit": effective_new_limit,
            "seconds_per_question": seconds_per_question,
            "queue_total": len(filtered),
            "due_total": sum(1 for item in filtered if item.get("is_due")),
            "counts": counts,
            "truncated": len(filtered) > len(kept),
            "estimated_minutes": estimated,
            "items": items,
        }
