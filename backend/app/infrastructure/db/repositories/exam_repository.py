import json
import uuid

from backend.app.infrastructure.db.connection import transaction


class ExamRepository:
    def __init__(self, db_path: str):
        self.db_path = db_path

    def create_profile(self, user_id: str, name: str, description: str = "") -> dict:
        profile_id = str(uuid.uuid4())
        with transaction(self.db_path) as conn:
            conn.execute("INSERT INTO exam_profiles(id, user_id, name, description) VALUES (?, ?, ?, ?)", (profile_id, user_id, name, description))
        return self.get_profile(profile_id, user_id)

    def get_profile(self, profile_id: str, user_id: str) -> dict | None:
        with transaction(self.db_path) as conn:
            row = conn.execute("SELECT * FROM exam_profiles WHERE id = ? AND user_id = ?", (profile_id, user_id)).fetchone()
            return dict(row) if row else None

    def list_profiles(self, user_id: str) -> list[dict]:
        with transaction(self.db_path) as conn:
            rows = conn.execute("SELECT * FROM exam_profiles WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()
            results = []
            for r in rows:
                p = dict(r)
                bp = self.latest_blueprint(user_id, p["id"])
                p["latest_blueprint"] = bp
                results.append(p)
            return results

    def save_blueprint(self, user_id: str, profile_id: str, blueprint: dict) -> dict:
        with transaction(self.db_path) as conn:
            profile = conn.execute("SELECT id FROM exam_profiles WHERE id = ? AND user_id = ?", (profile_id, user_id)).fetchone()
            if not profile:
                raise LookupError("exam profile not found")
            version = conn.execute("SELECT COALESCE(MAX(version_number), 0) + 1 FROM exam_blueprints WHERE profile_id = ?", (profile_id,)).fetchone()[0]
            blueprint_id = str(uuid.uuid4())
            conn.execute("INSERT INTO exam_blueprints(id, profile_id, version_number, blueprint_json, created_by) VALUES (?, ?, ?, ?, ?)", (blueprint_id, profile_id, version, json.dumps(blueprint, ensure_ascii=False), user_id))
            return {"id": blueprint_id, "profile_id": profile_id, "version_number": version, "blueprint": blueprint}

    def latest_blueprint(self, user_id: str, profile_id: str) -> dict | None:
        with transaction(self.db_path) as conn:
            row = conn.execute(
                """SELECT b.id, b.profile_id, b.version_number, b.blueprint_json
                   FROM exam_blueprints b JOIN exam_profiles p ON p.id = b.profile_id
                   WHERE b.profile_id = ? AND p.user_id = ?
                   ORDER BY b.version_number DESC LIMIT 1""",
                (profile_id, user_id),
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["blueprint"] = json.loads(result.pop("blueprint_json"))
            return result

    def get_blueprint(self, user_id: str, blueprint_id: str) -> dict | None:
        with transaction(self.db_path) as conn:
            row = conn.execute(
                """SELECT b.id, b.profile_id, b.version_number, b.blueprint_json
                   FROM exam_blueprints b JOIN exam_profiles p ON p.id = b.profile_id
                   WHERE b.id = ? AND p.user_id = ?""",
                (blueprint_id, user_id),
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["blueprint"] = json.loads(result.pop("blueprint_json"))
            return result

    def list_history(
        self,
        user_id: str,
        range_days: int | None = None,
        via: str | None = None,
    ) -> list[dict]:
        """Completed mock exams for one user, newest first.

        The stored ``result_json`` is the historical report; this endpoint only
        summarises it, so later question edits cannot rewrite a past result.
        ``via`` filters on the recorded finish reason (manual / timeout).
        """
        sql = """SELECT s.id AS session_id, s.bank_id, s.exam_profile_id, s.blueprint_id,
                        s.created_at, s.completed_at, s.time_spent, s.result_json,
                        b.name AS bank_name, p.name AS profile_name
                 FROM practice_sessions s
                 LEFT JOIN question_banks b ON b.id = s.bank_id
                 LEFT JOIN exam_profiles p ON p.id = s.exam_profile_id
                 WHERE s.user_id = ? AND s.mode = 'EXAM'
                   AND s.is_completed = 1 AND s.status = 'completed'
                   AND s.result_json IS NOT NULL AND s.result_json != ''"""
        params: list = [user_id]
        if range_days:
            sql += " AND datetime(replace(COALESCE(s.completed_at, s.created_at), 'T', ' ')) >= datetime('now', ?)"
            params.append(f"-{int(range_days)} days")
        sql += " ORDER BY COALESCE(s.completed_at, s.created_at) DESC"
        with transaction(self.db_path) as conn:
            rows = [dict(row) for row in conn.execute(sql, params).fetchall()]

        history: list[dict] = []
        for row in rows:
            try:
                report = json.loads(row.pop("result_json") or "{}")
            except (TypeError, ValueError):
                report = {}
            finish_reason = report.get("finish_reason") or "manual"
            if via and finish_reason != via:
                continue
            history.append({
                "session_id": row["session_id"],
                "bank_id": row["bank_id"],
                "bank_name": row["bank_name"] or "未知题库",
                "exam_profile_id": row["exam_profile_id"],
                "profile_name": row["profile_name"],
                "blueprint_id": row["blueprint_id"],
                "created_at": row["created_at"],
                "completed_at": row["completed_at"],
                "finish_reason": finish_reason,
                "time_spent": int(row.get("time_spent") or report.get("time_spent") or 0),
                "score": report.get("score"),
                "raw_score": report.get("raw_score", report.get("score")),
                "objective_full_score": report.get("objective_full_score"),
                "paper_full_score": report.get("paper_full_score"),
                "score_rate": report.get("score_rate"),
                "accuracy": report.get("accuracy"),
                "answered_accuracy": report.get("answered_accuracy"),
                "answered_count": report.get("answered_count"),
                "total_questions": report.get("total_questions"),
                "objective_total": report.get("objective_total"),
            })
        return history
