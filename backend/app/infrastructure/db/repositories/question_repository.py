from datetime import datetime, timezone
import json
import sqlite3
import uuid
from typing import Any, Dict, List

from backend.app.infrastructure.db.connection import transaction

BANK_MEMBERSHIP_TRIGGER_MESSAGE = "question already belongs to a bank"

# Mirrors ``score_answer``'s correctness -> mastery mapping so a verdict kept
# from an unreinterpretable attempt is read the same way a fresh score would be.
_MASTERY_BY_CORRECTNESS = {
    "CORRECT": "MASTERED",
    "PARTIAL": "PARTIAL",
    "INCORRECT": "WEAK",
}


def _parsed_attempt_time(value) -> datetime:
    """Order attempts by their real time, not by string comparison."""
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return datetime.max.replace(tzinfo=timezone.utc)
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


class QuestionBankConflictError(ValueError):
    """A question may belong to exactly one bank (UX redesign decision 2).

    Subclasses ValueError so the existing API routes render it as a 4xx
    instead of letting a trigger-raised sqlite3.IntegrityError become a 500.
    """


class VersionConflictError(Exception):
    def __init__(self, message: str, base_version_number: int, current_version_number: int):
        super().__init__(message)
        self.message = message
        self.base_version_number = base_version_number
        self.current_version_number = current_version_number

    def to_dict(self) -> dict:
        return {
            "error": "version_conflict",
            "message": self.message,
            "base_version_number": self.base_version_number,
            "current_version_number": self.current_version_number,
        }


class StaleQuestionVersionError(ValueError):
    """The refresh targeted a version that is no longer the effective one."""

    def __init__(self, message: str, expected_version_id: str, current_version_id: str, current_version_number: int):
        super().__init__(message)
        self.message = message
        self.expected_version_id = expected_version_id
        self.current_version_id = current_version_id
        self.current_version_number = current_version_number

    def to_dict(self) -> dict:
        return {
            "error": "stale_question_version",
            "message": self.message,
            "expected_question_version_id": self.expected_version_id,
            "current_question_version_id": self.current_version_id,
            "current_version_number": self.current_version_number,
        }


class QuestionRepository:
    def __init__(self, db_path: str):
        self.db_path = db_path

    @staticmethod
    def _insert_bank_question_item(conn, bank_id: str, question_id: str) -> None:
        """Attach a question to its single bank.

        Migration 23 installs a trigger that aborts a second membership. Turn
        that IntegrityError into a domain conflict so every caller maps it to a
        4xx (the routes already catch ValueError) rather than a 500.
        """
        try:
            conn.execute(
                "INSERT INTO bank_question_items(bank_id, question_id) VALUES (?, ?)",
                (bank_id, question_id),
            )
        except sqlite3.IntegrityError as exc:
            if BANK_MEMBERSHIP_TRIGGER_MESSAGE in str(exc):
                raise QuestionBankConflictError(
                    "question already belongs to a bank; copy it to create a new question instead"
                ) from exc
            raise

    def create_versioned_question(self, user_id: str, bank_id: str, payload: Dict[str, Any], conn=None) -> dict:
        if conn is not None:
            return self._create_versioned_question_on_conn(conn, user_id, bank_id, payload)
        with transaction(self.db_path) as c:
            return self._create_versioned_question_on_conn(c, user_id, bank_id, payload)

    def _create_versioned_question_on_conn(self, conn, user_id: str, bank_id: str, payload: Dict[str, Any]) -> dict:
        from backend.app.domain.content.validators import validate_question_invariants
        norm_type, norm_ans, norm_opts = validate_question_invariants(
            payload.get("type", "SINGLE"),
            payload.get("stem", ""),
            payload.get("options", []),
            payload.get("answer", ""),
        )
        payload = {**payload, "type": norm_type, "answer": norm_ans, "options": norm_opts}
        question_id = str(uuid.uuid4())
        version_id = str(uuid.uuid4())
        member = conn.execute(
            "SELECT role FROM question_bank_members WHERE bank_id = ? AND user_id = ?",
            (bank_id, user_id),
        ).fetchone()
        if not member or member[0] not in ("ADMIN", "EDITOR"):
            raise PermissionError("user cannot edit this question bank")
        if payload.get("chapter_id"):
            chap = conn.execute("SELECT 1 FROM chapters WHERE id = ? AND bank_id = ?", (payload["chapter_id"], bank_id)).fetchone()
            if not chap:
                raise ValueError(f"Chapter '{payload['chapter_id']}' does not belong to bank '{bank_id}'")
        conn.execute("INSERT INTO questions(id, created_by) VALUES (?, ?)", (question_id, user_id))
        conn.execute(
            """INSERT INTO question_versions(
                id, question_id, version_number, type, stem, options_json, answer,
                explanation, difficulty, tags_json, created_by, chapter_id
            ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                version_id,
                question_id,
                payload.get("type", "SINGLE"),
                payload["stem"],
                json.dumps(payload.get("options", []), ensure_ascii=False),
                payload.get("answer", ""),
                payload.get("explanation", ""),
                int(payload["difficulty"]) if payload.get("difficulty") is not None else 0,
                json.dumps(payload.get("tags", []), ensure_ascii=False),
                user_id,
                payload.get("chapter_id"),
            ),
        )
        # EE-007: Entity-based knowledge tags mapping
        for tag_name in (payload.get("tags") or []):
            t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (bank_id, tag_name)).fetchone()
            if not t_row:
                tag_id = str(uuid.uuid4())
                conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (tag_id, bank_id, tag_name))
            else:
                tag_id = t_row[0]
            conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (version_id, tag_id))
        self._insert_bank_question_item(conn, bank_id, question_id)
        return self.get_for_user(question_id, user_id, conn=conn)

    def batch_create_or_update_questions(
        self,
        user_id: str,
        bank_id: str,
        operations: List[Dict[str, Any]],
        conn=None,
    ) -> List[Dict[str, Any]]:
        """Atomically insert new questions or create next versions within a single database transaction (EXAM-MASTER pattern)."""
        created_ids = []
        if conn is not None:
            return self._batch_create_or_update_on_conn(conn, user_id, bank_id, operations, created_ids)
        with transaction(self.db_path) as c:
            return self._batch_create_or_update_on_conn(c, user_id, bank_id, operations, created_ids)

    def _batch_create_or_update_on_conn(
        self,
        conn,
        user_id: str,
        bank_id: str,
        operations: List[Dict[str, Any]],
        created_ids: list,
    ):
        member = conn.execute(
            "SELECT role FROM question_bank_members WHERE bank_id = ? AND user_id = ?",
            (bank_id, user_id),
        ).fetchone()
        if not member or member[0] not in ("ADMIN", "EDITOR"):
            raise PermissionError("user cannot edit this question bank")

        active_exam_qids = self._get_active_exam_question_ids(conn)
        for op_info in operations:
            op = op_info.get("op", "create")
            payload = op_info["payload"]
            from backend.app.domain.content.validators import validate_question_invariants
            norm_type, norm_ans, norm_opts = validate_question_invariants(
                payload.get("type", "SINGLE"),
                payload.get("stem", ""),
                payload.get("options", []),
                payload.get("answer", ""),
            )
            payload = {**payload, "type": norm_type, "answer": norm_ans, "options": norm_opts}
            if op == "merge":
                target_qid = op_info["question_id"]
                if target_qid in active_exam_qids:
                    raise PermissionError("cannot edit question while exam is active")
                current_max = conn.execute(
                    "SELECT COALESCE(MAX(version_number), 0) FROM question_versions WHERE question_id = ?",
                    (target_qid,),
                ).fetchone()[0]
                v_id = str(uuid.uuid4())
                conn.execute(
                    """INSERT INTO question_versions(
                        id, question_id, version_number, type, stem, options_json, answer,
                        explanation, difficulty, tags_json, created_by, chapter_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        v_id,
                        target_qid,
                        current_max + 1,
                        payload.get("type", "SINGLE"),
                        payload["stem"],
                        json.dumps(payload.get("options", []), ensure_ascii=False),
                        payload.get("answer", ""),
                        payload.get("explanation", ""),
                        int(payload["difficulty"]) if payload.get("difficulty") is not None else 0,
                        json.dumps(payload.get("tags", []), ensure_ascii=False),
                        user_id,
                        payload.get("chapter_id"),
                    ),
                )
                for tag_name in (payload.get("tags") or []):
                    t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (bank_id, tag_name)).fetchone()
                    if not t_row:
                        t_id = str(uuid.uuid4())
                        conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (t_id, bank_id, tag_name))
                    else:
                        t_id = t_row[0]
                    conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (v_id, t_id))
                created_ids.append(target_qid)
            else:
                new_qid = str(uuid.uuid4())
                new_vid = str(uuid.uuid4())
                conn.execute("INSERT INTO questions(id, created_by) VALUES (?, ?)", (new_qid, user_id))
                conn.execute(
                    """INSERT INTO question_versions(
                        id, question_id, version_number, type, stem, options_json, answer,
                        explanation, difficulty, tags_json, created_by, chapter_id
                    ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        new_vid,
                        new_qid,
                        payload.get("type", "SINGLE"),
                        payload["stem"],
                        json.dumps(payload.get("options", []), ensure_ascii=False),
                        payload.get("answer", ""),
                        payload.get("explanation", ""),
                        int(payload["difficulty"]) if payload.get("difficulty") is not None else 0,
                        json.dumps(payload.get("tags", []), ensure_ascii=False),
                        user_id,
                        payload.get("chapter_id"),
                    ),
                )
                for tag_name in (payload.get("tags") or []):
                    t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (bank_id, tag_name)).fetchone()
                    if not t_row:
                        t_id = str(uuid.uuid4())
                        conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (t_id, bank_id, tag_name))
                    else:
                        t_id = t_row[0]
                    conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (new_vid, t_id))
                self._insert_bank_question_item(conn, bank_id, new_qid)
                created_ids.append(new_qid)

        results = []
        for qid in created_ids:
            q = self.get_for_user(qid, user_id, conn=conn)
            if q:
                results.append(q)
        return results

    # ------------------------------------------------------------------
    # Content batch operations (EE-030): all-or-nothing metadata moves.
    # ------------------------------------------------------------------
    BATCH_OPERATIONS = {"chapter", "add_tags", "remove_tags", "move", "copy", "archive", "restore"}
    BATCH_LIMIT = 500

    def _require_bank_editor(self, conn, bank_id: str, user_id: str, message: str) -> str:
        row = conn.execute(
            "SELECT role FROM question_bank_members WHERE bank_id = ? AND user_id = ?",
            (bank_id, user_id),
        ).fetchone()
        if not row or row[0] not in ("ADMIN", "EDITOR"):
            raise PermissionError(message)
        return row[0]

    def _sync_version_tags(self, conn, bank_id: str, version_id: str, tags: List[str]) -> None:
        """Make question_tag_items exactly match the given tag names for one version."""
        conn.execute("DELETE FROM question_tag_items WHERE question_version_id = ?", (version_id,))
        for tag_name in tags or []:
            name = str(tag_name or "").strip()
            if not name:
                continue
            row = conn.execute(
                "SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?",
                (bank_id, name),
            ).fetchone()
            if row:
                tag_id = row[0]
            else:
                tag_id = str(uuid.uuid4())
                conn.execute(
                    "INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)",
                    (tag_id, bank_id, name),
                )
            conn.execute(
                "INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)",
                (version_id, tag_id),
            )

    def _map_chapter_to_bank(self, conn, source_chapter_id: str | None, target_bank_id: str) -> str | None:
        if not source_chapter_id:
            return None
        source = conn.execute("SELECT name FROM chapters WHERE id = ?", (source_chapter_id,)).fetchone()
        if not source:
            return None
        existing = conn.execute(
            "SELECT id FROM chapters WHERE bank_id = ? AND name = ?",
            (target_bank_id, source[0]),
        ).fetchone()
        if existing:
            return existing[0]
        chapter_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO chapters(id, bank_id, name) VALUES (?, ?, ?)",
            (chapter_id, target_bank_id, source[0]),
        )
        return chapter_id

    def _copy_latest_on_conn(self, conn, user_id: str, target_bank_id: str, source: dict) -> str:
        new_question_id = str(uuid.uuid4())
        new_version_id = str(uuid.uuid4())
        chapter_id = self._map_chapter_to_bank(conn, source.get("chapter_id"), target_bank_id)
        tags = json.loads(source.get("tags_json") or "[]")
        conn.execute("INSERT INTO questions(id, created_by) VALUES (?, ?)", (new_question_id, user_id))
        conn.execute(
            """INSERT INTO question_versions(
                id, question_id, version_number, type, stem, options_json, answer,
                explanation, difficulty, tags_json, created_by, chapter_id
            ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                new_version_id,
                new_question_id,
                source.get("type", "SINGLE"),
                source.get("stem", ""),
                source.get("options_json") or "[]",
                source.get("answer", ""),
                source.get("explanation", ""),
                int(source.get("difficulty") or 0),
                source.get("tags_json") or "[]",
                user_id,
                chapter_id,
            ),
        )
        self._sync_version_tags(conn, target_bank_id, new_version_id, tags)
        self._insert_bank_question_item(conn, target_bank_id, new_question_id)
        return new_question_id

    def batch_mutate_questions(
        self,
        user_id: str,
        bank_id: str,
        question_ids: List[str],
        operation: str,
        chapter_id: str | None = None,
        tags: List[str] | None = None,
        target_bank_id: str | None = None,
    ) -> dict:
        """Apply one metadata/move/copy/archive operation to a set of bank questions.

        The whole batch is validated before the first write and executes inside a
        single transaction, so a rejected or invalid item leaves no partial state.
        """
        ids: List[str] = []
        seen = set()
        for raw in question_ids or []:
            qid = str(raw or "").strip()
            if qid and qid not in seen:
                ids.append(qid)
                seen.add(qid)
        if not ids:
            raise ValueError("question_ids cannot be empty")
        if len(ids) > self.BATCH_LIMIT:
            raise ValueError(f"batch size cannot exceed {self.BATCH_LIMIT}")

        op = str(operation or "").strip().lower()
        if op not in self.BATCH_OPERATIONS:
            raise ValueError("unsupported batch operation")

        clean_tags: List[str] = []
        for raw in tags or []:
            name = str(raw or "").strip()
            if name and name not in clean_tags:
                clean_tags.append(name)
        if op in {"add_tags", "remove_tags"} and not clean_tags:
            raise ValueError("tags cannot be empty for this operation")

        target_bank_id = (target_bank_id or "").strip() or None
        if op in {"move", "copy"}:
            if not target_bank_id:
                raise ValueError("target_bank_id is required for move/copy")
            if target_bank_id == bank_id:
                raise ValueError("target bank must differ from the source bank")

        with transaction(self.db_path) as conn:
            self._require_bank_editor(conn, bank_id, user_id, "user cannot edit this question bank")
            if op in {"move", "copy"}:
                self._require_bank_editor(conn, target_bank_id, user_id, "user cannot edit the target question bank")
                target_bank = conn.execute(
                    "SELECT 1 FROM question_banks WHERE id = ? AND is_deleted = 0",
                    (target_bank_id,),
                ).fetchone()
                if not target_bank:
                    raise LookupError("target bank not found")

            if op == "chapter" and chapter_id:
                chapter = conn.execute(
                    "SELECT 1 FROM chapters WHERE id = ? AND bank_id = ?",
                    (chapter_id, bank_id),
                ).fetchone()
                if not chapter:
                    raise ValueError("chapter does not belong to this bank")

            rows: List[dict] = []
            for qid in ids:
                row = conn.execute(
                    """SELECT q.id, q.is_deleted, qv.id AS version_id, qv.version_number,
                              qv.type, qv.stem, qv.options_json, qv.answer, qv.explanation,
                              qv.difficulty, qv.tags_json, qv.chapter_id
                       FROM questions q
                       JOIN bank_question_items i ON i.question_id = q.id AND i.bank_id = ?
                       JOIN question_versions qv ON qv.question_id = q.id
                         AND qv.version_number = (
                           SELECT MAX(version_number) FROM question_versions WHERE question_id = q.id
                         )
                       WHERE q.id = ?""",
                    (bank_id, qid),
                ).fetchone()
                if not row:
                    raise LookupError(f"question '{qid}' not found in this bank")
                rows.append(dict(row))

            active_exam_qids = self._get_active_exam_question_ids(conn)
            locked = [row["id"] for row in rows if row["id"] in active_exam_qids]
            if locked:
                raise PermissionError("cannot edit question while exam is active")

            archived = [row["id"] for row in rows if row["is_deleted"]]
            if archived and op not in {"archive", "restore"}:
                raise ValueError("archived questions must be restored before this operation")

            if op == "chapter":
                for row in rows:
                    conn.execute(
                        "UPDATE question_versions SET chapter_id = ? WHERE id = ?",
                        (chapter_id or None, row["version_id"]),
                    )
                    conn.execute(
                        "UPDATE questions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (row["id"],),
                    )
            elif op in {"add_tags", "remove_tags"}:
                for row in rows:
                    current = json.loads(row.get("tags_json") or "[]")
                    if op == "add_tags":
                        next_tags = current + [name for name in clean_tags if name not in current]
                    else:
                        remove_set = set(clean_tags)
                        next_tags = [name for name in current if name not in remove_set]
                    if next_tags == current:
                        continue
                    conn.execute(
                        "UPDATE question_versions SET tags_json = ? WHERE id = ?",
                        (json.dumps(next_tags, ensure_ascii=False), row["version_id"]),
                    )
                    self._sync_version_tags(conn, bank_id, row["version_id"], next_tags)
                    conn.execute(
                        "UPDATE questions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (row["id"],),
                    )
            elif op == "move":
                for row in rows:
                    mapped_chapter = self._map_chapter_to_bank(conn, row.get("chapter_id"), target_bank_id)
                    conn.execute(
                        "UPDATE question_versions SET chapter_id = ? WHERE id = ?",
                        (mapped_chapter, row["version_id"]),
                    )
                    # One home per question: remove the source membership before
                    # adding the target one, both inside this transaction.
                    conn.execute(
                        "DELETE FROM bank_question_items WHERE bank_id = ? AND question_id = ?",
                        (bank_id, row["id"]),
                    )
                    self._insert_bank_question_item(conn, target_bank_id, row["id"])
                    current = json.loads(row.get("tags_json") or "[]")
                    self._sync_version_tags(conn, target_bank_id, row["version_id"], current)
                    conn.execute(
                        "UPDATE questions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (row["id"],),
                    )
            elif op == "copy":
                for row in rows:
                    self._copy_latest_on_conn(conn, user_id, target_bank_id, row)
            else:  # archive / restore
                flag = 1 if op == "archive" else 0
                archived_at_sql = "CURRENT_TIMESTAMP" if op == "archive" else "NULL"
                for row in rows:
                    conn.execute(
                        f"UPDATE questions SET is_deleted = ?, archived_at = {archived_at_sql}, "
                        "updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (flag, row["id"]),
                    )

            audit_id = str(uuid.uuid4())
            conn.execute(
                """INSERT INTO audit_logs(id, user_id, action, entity_type, entity_id, details_json)
                   VALUES (?, ?, 'BANK_QUESTIONS_BATCH', 'BANK', ?, ?)""",
                (
                    audit_id,
                    user_id,
                    bank_id,
                    json.dumps(
                        {
                            "operation": op,
                            "question_ids": ids,
                            "chapter_id": chapter_id,
                            "tags": clean_tags,
                            "target_bank_id": target_bank_id,
                        },
                        ensure_ascii=False,
                    ),
                ),
            )

            return {
                "bank_id": bank_id,
                "operation": op,
                "affected": len(rows),
                "question_ids": [row["id"] for row in rows],
                "target_bank_id": target_bank_id if op in {"move", "copy"} else None,
            }

    def _get_active_exam_question_ids(self, c, user_id: str | None = None) -> set:
        from datetime import datetime, timezone
        now_dt = datetime.now(timezone.utc)

        def _is_active(row):
            q_json, time_limit, created_at_str = row
            if time_limit and int(time_limit) > 0 and created_at_str:
                try:
                    c_dt = datetime.fromisoformat(str(created_at_str).replace("Z", "+00:00"))
                    if c_dt.tzinfo is None:
                        c_dt = c_dt.replace(tzinfo=timezone.utc)
                    # 允许 60 秒缓冲区，超出则视为超时失效会话，不再锁定题库题目
                    if (now_dt - c_dt).total_seconds() > int(time_limit) * 60 + 60:
                        return False
                except Exception:
                    pass
            return True

        if user_id:
            rows = c.execute(
                "SELECT questions_json, time_limit, created_at FROM practice_sessions WHERE user_id = ? AND mode = 'EXAM' AND is_completed = 0",
                (user_id,),
            ).fetchall()
        else:
            rows = c.execute(
                "SELECT questions_json, time_limit, created_at FROM practice_sessions WHERE mode = 'EXAM' AND is_completed = 0",
            ).fetchall()
        exam_qids = set()
        for r in rows:
            if r[0] and _is_active(r):
                try:
                    for item in json.loads(r[0]):
                        qid = item.get("question_id")
                        if qid:
                            exam_qids.add(qid)
                except Exception:
                    pass
        return exam_qids

    def get_for_user(self, question_id: str, user_id: str, conn=None) -> dict | None:
        def _query(c):
            row = c.execute(
                """SELECT q.id, q.is_deleted, q.archived_at, qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id, i.bank_id
                   FROM questions q
                   JOIN question_versions qv ON qv.question_id = q.id
                   JOIN bank_question_items i ON i.question_id = q.id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE q.id = ? AND qv.version_number = (
                     SELECT MAX(version_number) FROM question_versions WHERE question_id = q.id
                   )""",
                (user_id, question_id),
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["archived"] = bool(result.pop("is_deleted"))
            result["options"] = json.loads(result.pop("options_json"))
            result["tags"] = json.loads(result.pop("tags_json"))
            if result["id"] in self._get_active_exam_question_ids(c, user_id):
                result["answer"] = ""
                result["explanation"] = ""
            result["locked_by_active_exam"] = result["id"] in self._get_active_exam_question_ids(c)
            return result

        if conn is not None:
            return _query(conn)
        with transaction(self.db_path) as c:
            return _query(c)

    def get_version_for_user(self, question_id: str, version_id: str, user_id: str) -> dict | None:
        with transaction(self.db_path) as conn:
            row = conn.execute(
                """SELECT q.id, qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id, i.bank_id
                   FROM questions q JOIN question_versions qv ON qv.question_id = q.id
                   JOIN bank_question_items i ON i.question_id = q.id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE q.id = ? AND qv.id = ?""",
                (user_id, question_id, version_id),
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["options"] = json.loads(result.pop("options_json"))
            result["tags"] = json.loads(result.pop("tags_json"))
            return result

    def get_version_for_session(self, question_id: str, version_id: str, user_id: str, session_id: str) -> dict | None:
        """Resolve a question version that this user's own session snapshot pinned.

        A question may be moved to another bank (or archived) while a member is
        still mid-session. The snapshot taken at session start is the contract
        that keeps that in-progress practice working: it is proof of prior
        access to this exact version. We therefore resolve the version without
        requiring current bank membership, but only when the user owns a
        session whose snapshot actually contains that question + version.
        """
        with transaction(self.db_path) as conn:
            session = conn.execute(
                "SELECT questions_json FROM practice_sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            ).fetchone()
            if not session:
                return None
            try:
                snapshot = json.loads(session[0] or "[]")
            except (TypeError, ValueError):
                return None
            if not any(
                item.get("question_id") == question_id and item.get("version_id") == version_id
                for item in snapshot
                if isinstance(item, dict)
            ):
                return None
            row = conn.execute(
                """SELECT q.id, qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id,
                          (SELECT i.bank_id FROM bank_question_items i
                           WHERE i.question_id = q.id LIMIT 1) AS bank_id
                   FROM questions q JOIN question_versions qv ON qv.question_id = q.id
                   WHERE q.id = ? AND qv.id = ?""",
                (question_id, version_id),
            ).fetchone()
            if not row:
                return None
            result = dict(row)
            result["options"] = json.loads(result.pop("options_json"))
            result["tags"] = json.loads(result.pop("tags_json"))
            return result

    def list_for_snapshot(self, snapshot: list[dict], user_id: str, session_id: str | None = None) -> list[dict]:
        result = []
        with transaction(self.db_path) as conn:
            active_exam_qids = self._get_active_exam_question_ids(conn, user_id)
        for ref in snapshot:
            question = None
            if session_id is not None:
                question = self.get_version_for_session(ref["question_id"], ref["version_id"], user_id, session_id)
            if question is None:
                question = self.get_version_for_user(ref["question_id"], ref["version_id"], user_id)
            if question:
                # Keep historical stats attributed to the bank the question was
                # reached through when the session started, even if it has since
                # been moved to another bank.
                if ref.get("bank_id"):
                    question["bank_id"] = ref["bank_id"]
                if question["id"] in active_exam_qids:
                    question["answer"] = ""
                    question["explanation"] = ""
                result.append(question)
        return result

    def list_for_bank(self, bank_id: str, user_id: str) -> List[dict]:
        with transaction(self.db_path) as conn:
            rows = conn.execute(
                """SELECT q.id, qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id, i.bank_id
                   FROM bank_question_items i
                   JOIN questions q ON q.id = i.question_id
                   JOIN question_versions qv ON qv.question_id = q.id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   LEFT JOIN kill_records k ON k.question_id = q.id AND k.user_id = ?
                   WHERE i.bank_id = ? AND q.is_deleted = 0 AND qv.version_number = (
                     SELECT MAX(version_number) FROM question_versions WHERE question_id = q.id
                   ) AND k.question_id IS NULL ORDER BY q.created_at ASC, q.rowid ASC""",
                (user_id, user_id, bank_id),
            ).fetchall()
            result = []
            active_qids = self._get_active_exam_question_ids(conn, user_id)
            for row in rows:
                item = dict(row)
                item["options"] = json.loads(item.pop("options_json"))
                item["tags"] = json.loads(item.pop("tags_json"))
                if item["id"] in active_qids:
                    item["answer"] = ""
                    item["explanation"] = ""
                result.append(item)
            return result

    def tag_ids_for_versions(self, version_ids: List[str]) -> Dict[str, List[str]]:
        """Current tag entities for a set of pinned question versions.

        The scope filter has to work on the version the session pins, not the
        bank's current tag list: a question whose tags changed after the
        snapshot must still be found or excluded by what it was worth then.
        """
        ids = [str(v) for v in (version_ids or []) if v]
        if not ids:
            return {}
        out: Dict[str, List[str]] = {}
        with transaction(self.db_path) as conn:
            # SQLite's bind limit is 999; chunk to stay safe on large banks.
            for start in range(0, len(ids), 500):
                chunk = ids[start:start + 500]
                placeholders = ",".join("?" for _ in chunk)
                rows = conn.execute(
                    f"""SELECT qti.question_version_id, qti.tag_id
                        FROM question_tag_items qti
                        WHERE qti.question_version_id IN ({placeholders})""",
                    tuple(chunk),
                ).fetchall()
                for version_id, tag_id in rows:
                    out.setdefault(version_id, []).append(tag_id)
        return out

    def list_content_for_bank(self, bank_id: str, user_id: str, include_archived: bool = False) -> List[dict]:
        """Return all questions belonging to the bank for content management without personal study/kill filtering."""
        archive_clause = "" if include_archived else "AND q.is_deleted = 0"
        with transaction(self.db_path) as conn:
            rows = conn.execute(
                f"""SELECT q.id, q.is_deleted, q.archived_at, q.created_at, q.updated_at,
                          qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id, i.bank_id
                   FROM bank_question_items i
                   JOIN questions q ON q.id = i.question_id
                   JOIN question_versions qv ON qv.question_id = q.id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE i.bank_id = ? {archive_clause} AND qv.version_number = (
                     SELECT MAX(version_number) FROM question_versions WHERE question_id = q.id
                   ) ORDER BY q.created_at ASC, q.rowid ASC""",
                (user_id, bank_id),
            ).fetchall()
            result = []
            active_qids = self._get_active_exam_question_ids(conn, user_id)
            global_active_qids = self._get_active_exam_question_ids(conn)
            # Tag entities are authoritative for current naming; tags_json on the
            # version stays an immutable historical snapshot (P2-2).
            tag_links: dict[str, list[str]] = {}
            has_links = conn.execute(
                """SELECT 1 FROM question_tag_items qti
                   JOIN question_versions qv ON qv.id = qti.question_version_id
                   JOIN bank_question_items i ON i.question_id = qv.question_id
                   WHERE i.bank_id = ? LIMIT 1""",
                (bank_id,),
            ).fetchone() is not None
            if has_links:
                for link in conn.execute(
                    """SELECT qti.question_version_id AS version_id, t.name AS name
                       FROM question_tag_items qti
                       JOIN question_versions qv ON qv.id = qti.question_version_id
                       JOIN bank_question_items i ON i.question_id = qv.question_id AND i.bank_id = ?
                       JOIN knowledge_tags t ON t.id = qti.tag_id
                       ORDER BY t.name""",
                    (bank_id,),
                ).fetchall():
                    tag_links.setdefault(link["version_id"], []).append(link["name"])
            for row in rows:
                item = dict(row)
                item["options"] = json.loads(item.pop("options_json"))
                snapshot_tags = json.loads(item.pop("tags_json") or "[]")
                item["tags"] = tag_links.get(item["version_id"], []) if has_links else snapshot_tags
                item["archived"] = bool(item.pop("is_deleted"))
                if item["id"] in active_qids:
                    item["answer"] = ""
                    item["explanation"] = ""
                item["locked_by_active_exam"] = item["id"] in global_active_qids
                result.append(item)
            return result

    def list_for_elimination(self, bank_id: str, user_id: str) -> List[dict]:
        """Return only questions explicitly killed by this user in an accessible bank."""
        with transaction(self.db_path) as conn:
            rows = conn.execute(
                """SELECT q.id, qv.id AS version_id, qv.version_number, qv.type,
                          qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id, i.bank_id
                   FROM bank_question_items i
                   JOIN questions q ON q.id = i.question_id
                   JOIN question_versions qv ON qv.question_id = q.id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   JOIN kill_records k ON k.question_id = q.id AND k.user_id = ?
                   WHERE i.bank_id = ? AND q.is_deleted = 0 AND qv.version_number = (
                     SELECT MAX(version_number) FROM question_versions WHERE question_id = q.id
                   ) ORDER BY q.created_at ASC""",
                (user_id, user_id, bank_id),
            ).fetchall()
            result = []
            for row in rows:
                item = dict(row)
                item["options"] = json.loads(item.pop("options_json"))
                item["tags"] = json.loads(item.pop("tags_json"))
                result.append(item)
            return result

    def create_next_version(self, user_id: str, question_id: str, payload: Dict[str, Any]) -> dict:
        with transaction(self.db_path) as conn:
            access = conn.execute(
                """SELECT i.bank_id FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ? AND m.role IN ('ADMIN', 'EDITOR')
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                raise PermissionError("user cannot edit this question")
            archived = conn.execute("SELECT is_deleted FROM questions WHERE id = ?", (question_id,)).fetchone()
            if archived and archived[0]:
                raise ValueError("archived question must be restored before editing")
            if question_id in self._get_active_exam_question_ids(conn):
                raise PermissionError("cannot edit question while exam is active")
            from backend.app.domain.content.validators import validate_question_invariants
            norm_type, norm_ans, norm_opts = validate_question_invariants(
                payload.get("type", "SINGLE"), payload.get("stem", ""), payload.get("options", []), payload.get("answer", "")
            )
            payload["type"] = norm_type
            payload["answer"] = norm_ans
            payload["options"] = norm_opts
            current = conn.execute("SELECT COALESCE(MAX(version_number), 0) FROM question_versions WHERE question_id = ?", (question_id,)).fetchone()[0]
            base_ver = payload.get("base_version_number")
            if base_ver is not None and int(base_ver) < current:
                should_reject = payload.get("reject_stale", False) or not payload.get("allow_stale_branch", True)
                if should_reject:
                    conflict_id = str(uuid.uuid4())
                    conn.execute(
                        """INSERT INTO question_conflicts(id, question_id, user_id, base_version_number, server_version_number, client_version_number, is_resolved)
                           VALUES (?, ?, ?, ?, ?, ?, 0)""",
                        (conflict_id, question_id, user_id, int(base_ver), current, current),
                    )
                    conn.commit()
                    raise VersionConflictError(
                        message="Question has been modified by another user. Reload the latest version before editing.",
                        base_version_number=int(base_ver),
                        current_version_number=current,
                    )
            next_ver = current + 1
            version_id = str(uuid.uuid4())
            prev_chap = conn.execute("SELECT chapter_id FROM question_versions WHERE question_id = ? AND version_number = ?", (question_id, current)).fetchone()
            bank_id = access[0]
            if "chapter_id" in payload:
                chap_id = payload.get("chapter_id") or None
                if chap_id:
                    chap = conn.execute("SELECT 1 FROM chapters WHERE id = ? AND bank_id = ?", (chap_id, bank_id)).fetchone()
                    if not chap:
                        raise ValueError(f"Chapter '{chap_id}' does not belong to bank '{bank_id}'")
            else:
                chap_id = prev_chap[0] if prev_chap else None
            conn.execute(
                """INSERT INTO question_versions(
                    id, question_id, version_number, type, stem, options_json, answer,
                    explanation, difficulty, tags_json, created_by, chapter_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    version_id, question_id, next_ver, payload.get("type", "SINGLE"), payload["stem"],
                    json.dumps(payload.get("options", []), ensure_ascii=False), payload.get("answer", ""),
                    payload.get("explanation", ""), int(payload["difficulty"]) if payload.get("difficulty") is not None else 0,
                    json.dumps(payload.get("tags", []), ensure_ascii=False), user_id,
                    chap_id,
                ),
            )
            # EE-007: Entity-based knowledge tags mapping
            bank_id = access[0]
            for tag_name in (payload.get("tags") or []):
                t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (bank_id, tag_name)).fetchone()
                if not t_row:
                    tag_id = str(uuid.uuid4())
                    conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (tag_id, bank_id, tag_name))
                else:
                    tag_id = t_row[0]
                conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (version_id, tag_id))
            base_ver = payload.get("base_version_number")
            if base_ver is not None and int(base_ver) < current:
                conflict_id = str(uuid.uuid4())
                conn.execute(
                    """INSERT INTO question_conflicts(id, question_id, user_id, base_version_number, server_version_number, client_version_number, is_resolved)
                       VALUES (?, ?, ?, ?, ?, ?, 0)""",
                    (conflict_id, question_id, user_id, int(base_ver), current, next_ver),
                )
            # The retired "regrade_history" / "apply_fsrs" request fields are
            # accepted for wire compatibility but deliberately ignored: an edit
            # only creates a version. Current learning state is refreshed
            # separately through refresh_learning_state().
        return self.get_for_user(question_id, user_id)

    def refresh_learning_state(
        self,
        user_id: str,
        question_id: str,
        apply_fsrs: bool = False,
        expected_question_version_id: str | None = None,
    ) -> dict:
        """Re-interpret every learner's historical attempts under one confirmed version.

        Called by an editor who just changed the scoring answer. The edit request
        carries the version it created; a refresh without that version could
        silently re-score under a newer edit made by someone else, so the target
        version is confirmed inside the same write transaction.

        Historical Attempt rows are never touched (CORE-INVARIANTS I2). A changed
        interpretation is stored as a CurrentAdjudication, and the current wrong
        state is recomputed per learner from that learner's *complete* effective
        verdict sequence:

        - an attempt that can be re-scored contributes its new verdict;
        - an attempt whose historical version cannot be re-scored still
          contributes the verdict that currently applies to it — its existing
          adjudication, else the verdict recorded at the time. Dropping such an
          attempt would let the surviving rows look complete and silently clear
          a mistake the learner really made;
        - an attempt whose provenance says the retired regrade path may have
          rewritten its stored verdict is not evidence at all: that learner's
          state is left untouched and FSRS refuses, because no faithful replay
          can be guaranteed.

        FSRS is replayed only from real review events (time, the user's own
        rating, the pre-attempt snapshot) of every auto-scored attempt. A
        subjective question is never replayed, and evidence that cannot be
        trusted refuses instead of being filtered out.

        ``per_user`` is the internal accounting view, keyed by learner. The API
        must project the caller's own entry: an editor must not learn whether
        other learners answered a question, nor whether grading changed for
        them.
        """
        with transaction(self.db_path) as conn:
            # Serialise the version check and the state update: two editors who
            # save concurrently must not both refresh against a stale view.
            conn.execute("BEGIN IMMEDIATE")
            access = conn.execute(
                """SELECT i.bank_id FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ? AND m.role IN ('ADMIN', 'EDITOR')
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                raise PermissionError("user cannot edit or refresh this question")

            target = self._confirm_refresh_version(conn, question_id, expected_question_version_id)

            from backend.app.domain.learning.scoring import score_answer
            from backend.app.domain.learning.version_compatibility import reinterpret_attempt
            from backend.app.domain.learning.recording_policy import recording_policy_is_determinate
            from backend.app.infrastructure.learning.fsrs_adapter import FSRS5 as FSRS
            fsrs = FSRS()

            attempts = conn.execute(
                """SELECT a.id, a.user_id, a.session_id, a.question_version_id, a.user_answer_json,
                          a.score_ratio, a.correctness, a.mastery_status, a.fsrs_rating,
                          a.card_snapshot_json, a.created_at, a.session_mode, a.history_provenance,
                          a.evaluator_at_time, a.rowid AS attempt_rowid,
                          s.mode AS joined_mode, s.config_json, s.blueprint_id
                   FROM answer_attempts a
                   LEFT JOIN practice_sessions s ON s.id = a.session_id
                   WHERE a.question_id = ?
                   ORDER BY a.user_id ASC, a.created_at ASC, a.rowid ASC""",
                (question_id,),
            ).fetchall()

            per_user_stats: dict[str, dict] = {}
            state_rows_by_user: dict[str, list[dict]] = {}
            fsrs_rows_by_user: dict[str, list[dict]] = {}
            untrusted_users: set[str] = set()
            now = datetime.now(timezone.utc).isoformat()

            def stats_for(owner_id: str) -> dict:
                return per_user_stats.setdefault(owner_id, {
                    "evaluated_any_attempts": False,
                    "changed_adjudications": False,
                    "wrong_state_changed": False,
                    "incompatible_evidence": False,
                    "missing_historical_evidence": False,
                })

            for att in attempts:
                owner_id = att["user_id"]
                # Evidence eligibility comes first, and the *reason* matters as
                # much as the decision. A determinate opt-out means the outcome
                # never entered the learning domain, so excluding it is
                # faithful. An undeterminable policy is not an opt-out: the
                # sequence cannot be trusted, so the learner's state is left
                # untouched and FSRS refuses instead of replaying a filtered
                # remainder that would look complete.
                records, policy_reason = self._session_records_mistakes_on_conn(conn, {
                    "mode": att["session_mode"] or att["joined_mode"],
                    "config_json": att["config_json"],
                    "blueprint_id": att["blueprint_id"],
                })
                if not records:
                    if recording_policy_is_determinate(policy_reason):
                        continue
                    stats_for(owner_id)["missing_historical_evidence"] = True
                    untrusted_users.add(owner_id)
                    continue

                historical = self._historical_version_on_conn(conn, att["question_version_id"], question_id)
                try:
                    user_ans = json.loads(att["user_answer_json"])
                except (TypeError, ValueError):
                    user_ans = att["user_answer_json"]

                ok, reason, translated = reinterpret_attempt(
                    historical, target, user_ans, att["history_provenance"],
                )
                if reason == "historical_evidence_untrusted":
                    # The stored verdict itself may have been rewritten by the
                    # retired regrade path, so neither it nor any other row of
                    # this learner's sequence can be trusted. Leave the state
                    # exactly as it is instead of recomputing from a guess.
                    stats_for(owner_id)["missing_historical_evidence"] = True
                    untrusted_users.add(owner_id)
                    continue

                if ok:
                    scored = score_answer(target["type"], translated, target["answer"])
                    if not scored["is_objective"]:
                        # Defensive: compatibility already rejects subjective
                        # types on either side, so this is unreachable.
                        stats_for(owner_id)["incompatible_evidence"] = True
                        continue
                    stats_for(owner_id)["evaluated_any_attempts"] = True
                    same = (
                        scored["correctness"] == att["correctness"]
                        and float(scored["score_ratio"]) == float(att["score_ratio"])
                    )
                    existing = conn.execute(
                        "SELECT current_correctness, current_score_ratio FROM current_adjudications WHERE attempt_id = ?",
                        (att["id"],),
                    ).fetchone()
                    if same:
                        if existing is not None:
                            conn.execute("DELETE FROM current_adjudications WHERE attempt_id = ?", (att["id"],))
                            stats_for(owner_id)["changed_adjudications"] = True
                    else:
                        # A repeated refresh against the same version is a no-op:
                        # it must not rewrite adjudicated_at (the time the current
                        # interpretation was first established) nor report a change.
                        already_current = (
                            existing is not None
                            and existing["current_correctness"] == scored["correctness"]
                            and float(existing["current_score_ratio"]) == float(scored["score_ratio"])
                            and conn.execute(
                                "SELECT 1 FROM current_adjudications WHERE attempt_id = ? AND based_on_question_version_id = ?",
                                (att["id"], target["id"]),
                            ).fetchone() is not None
                        )
                        if not already_current:
                            conn.execute(
                                """INSERT INTO current_adjudications(
                                     attempt_id, user_id, question_id, based_on_question_version_id,
                                     current_correctness, current_score_ratio, previous_correctness_at_time,
                                     reason, adjudicated_at
                                   ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ANSWER_CHANGED', ?)
                                   ON CONFLICT(attempt_id) DO UPDATE SET
                                     based_on_question_version_id=excluded.based_on_question_version_id,
                                     current_correctness=excluded.current_correctness,
                                     current_score_ratio=excluded.current_score_ratio,
                                     previous_correctness_at_time=excluded.previous_correctness_at_time,
                                     reason=excluded.reason,
                                     adjudicated_at=excluded.adjudicated_at""",
                                (
                                    att["id"], att["user_id"], question_id, target["id"],
                                    scored["correctness"], scored["score_ratio"], att["correctness"], now,
                                ),
                            )
                            stats_for(owner_id)["changed_adjudications"] = True
                    effective = {
                        "correctness": scored["correctness"],
                        "score_ratio": scored["score_ratio"],
                        "mastery_status": scored["mastery_status"],
                    }
                else:
                    if reason == "missing_historical_version":
                        stats_for(owner_id)["missing_historical_evidence"] = True
                    else:
                        stats_for(owner_id)["incompatible_evidence"] = True
                    # No fabricated adjudication and no state guess: the attempt
                    # still counts with the verdict that currently applies to it.
                    effective = self._effective_verdict_on_conn(conn, att)

                row = {
                    "id": att["id"],
                    "correctness": effective["correctness"],
                    "score_ratio": effective["score_ratio"],
                    "mastery_status": effective["mastery_status"],
                    "fsrs_rating": att["fsrs_rating"],
                    "card_snapshot_json": att["card_snapshot_json"],
                    "created_at": att["created_at"],
                    "attempt_rowid": att["attempt_rowid"],
                }
                state_rows_by_user.setdefault(owner_id, []).append(row)
                # A subjective attempt was never auto-scored, so it never
                # scheduled a review and is not part of the card's history.
                # Leaving it out is faithful, not a filtered replay.
                if att["evaluator_at_time"] != "UNGRADED" and reason != "subjective_attempt":
                    fsrs_rows_by_user.setdefault(owner_id, []).append(row)

            for owner_id, rows in state_rows_by_user.items():
                if owner_id in untrusted_users:
                    # Not even a partial recompute: the untrusted row could be
                    # the one that explains the stored mistake.
                    continue
                rows.sort(key=lambda row: (
                    _parsed_attempt_time(row.get("created_at")), int(row.get("attempt_rowid") or 0),
                ))
                if self._recompute_learning_state_on_conn(conn, owner_id, question_id, access[0], rows):
                    stats_for(owner_id)["wrong_state_changed"] = True

            fsrs_status, fsrs_refused_reason, fsrs_by_user = self._refresh_fsrs_status(
                conn, question_id, fsrs_rows_by_user, untrusted_users, fsrs, apply_fsrs,
            )
            fsrs_replayed = fsrs_status == "completed"

            fallback_fsrs = {
                "fsrs_status": "not_requested" if not apply_fsrs else "not_applicable",
                "fsrs_replayed": False,
                "fsrs_refused_reason": None,
            }
            per_user = {
                owner_id: {**entry, **fsrs_by_user.get(owner_id, fallback_fsrs)}
                for owner_id, entry in per_user_stats.items()
            }

            def any_user(key: str) -> bool:
                return any(entry[key] for entry in per_user.values())

            conn.execute(
                """INSERT INTO audit_logs(id, user_id, action, entity_type, entity_id, details_json)
                   VALUES (?, ?, 'LEARNING_STATE_REFRESHED', 'QUESTION', ?, ?)""",
                (str(uuid.uuid4()), user_id, question_id, json.dumps({
                    # Content facts only: the audit trail must not disclose
                    # another learner's evidence or learning state.
                    "based_on_version_number": target["version_number"],
                    "apply_fsrs": apply_fsrs,
                }, ensure_ascii=False)),
            )

            return {
                "question_id": question_id,
                "based_on_version_number": target["version_number"],
                "evaluated_any_attempts": any_user("evaluated_any_attempts"),
                "changed_adjudications": any_user("changed_adjudications"),
                "wrong_state_changed": any_user("wrong_state_changed"),
                "incompatible_evidence": any_user("incompatible_evidence"),
                "missing_historical_evidence": any_user("missing_historical_evidence"),
                "fsrs_status": fsrs_status,
                "fsrs_replayed": fsrs_replayed,
                "fsrs_refused_reason": fsrs_refused_reason,
                "per_user": per_user,
            }

    @staticmethod
    def _effective_verdict_on_conn(conn, att) -> dict:
        """The verdict that currently applies to an attempt we cannot re-score.

        The attempt still happened and still counts. Its current adjudication is
        our own latest re-scoring of it; otherwise the verdict recorded at the
        time is the only fact held. Both are used as-is — never re-guessed, and
        never dropped because the question changed.
        """
        adjudication = conn.execute(
            "SELECT current_correctness, current_score_ratio FROM current_adjudications WHERE attempt_id = ?",
            (att["id"],),
        ).fetchone()
        if adjudication is not None:
            correctness = adjudication["current_correctness"]
            score_ratio = adjudication["current_score_ratio"]
        else:
            correctness = att["correctness"]
            score_ratio = att["score_ratio"]
        return {
            "correctness": correctness,
            "score_ratio": float(score_ratio or 0.0),
            "mastery_status": _MASTERY_BY_CORRECTNESS.get(correctness, "UNSEEN"),
        }

    @staticmethod
    def _confirm_refresh_version(conn, question_id: str, expected_version_id: str | None) -> dict:
        """Resolve the version a refresh may run against, or reject it as stale.

        The version must belong to the question, must not be an unresolved
        conflict branch, and must still be the effective (highest-numbered) one.
        """
        latest = conn.execute(
            """SELECT qv.id, qv.type, qv.answer, qv.options_json, qv.stem, qv.version_number
               FROM questions q
               JOIN question_versions qv ON qv.question_id = q.id
               WHERE q.id = ?
               ORDER BY qv.version_number DESC LIMIT 1""",
            (question_id,),
        ).fetchone()
        if not latest:
            raise LookupError("question not found")

        if not expected_version_id:
            raise ValueError("expected_question_version_id is required")

        target = conn.execute(
            """SELECT qv.id, qv.type, qv.answer, qv.options_json, qv.stem, qv.version_number
               FROM question_versions qv
               WHERE qv.id = ? AND qv.question_id = ?""",
            (expected_version_id, question_id),
        ).fetchone()
        if not target:
            raise ValueError("question version does not belong to this question")

        branch = conn.execute(
            """SELECT 1 FROM question_conflicts
               WHERE question_id = ? AND is_resolved = 0
                 AND client_version_number = ? AND client_version_number > server_version_number
               LIMIT 1""",
            (question_id, target["version_number"]),
        ).fetchone()
        if branch:
            raise StaleQuestionVersionError(
                "Cannot refresh against an unresolved conflict branch. Resolve the conflict first.",
                expected_version_id=target["id"],
                current_version_id=latest["id"],
                current_version_number=latest["version_number"],
            )

        if target["id"] != latest["id"]:
            raise StaleQuestionVersionError(
                "The question has a newer version than the one this refresh targets. Reload and retry.",
                expected_version_id=target["id"],
                current_version_id=latest["id"],
                current_version_number=latest["version_number"],
            )

        result = dict(target)
        try:
            result["options"] = json.loads(result.pop("options_json") or "[]")
        except (TypeError, ValueError):
            result["options"] = []
        return result

    @staticmethod
    def _historical_version_on_conn(conn, version_id: str | None, question_id: str) -> dict | None:
        if not version_id:
            return None
        row = conn.execute(
            """SELECT id, type, stem, options_json, answer, version_number
               FROM question_versions WHERE id = ? AND question_id = ?""",
            (version_id, question_id),
        ).fetchone()
        if not row:
            return None
        result = dict(row)
        try:
            result["options"] = json.loads(result.pop("options_json") or "[]")
        except (TypeError, ValueError):
            result["options"] = []
        return result

    @staticmethod
    def _refresh_fsrs_status(conn, question_id: str, fsrs_rows_by_user: dict,
                             untrusted_users: set, fsrs, apply_fsrs: bool):
        """Replay each learner's review history and aggregate one honest status.

        A learner is refused when the review sequence cannot be replayed
        faithfully: either some attempt's provenance is untrustworthy
        (``incomplete_evidence``) or a participating row carries missing or
        invalid evidence. Filtering the difficult rows out and replaying the
        rest would make an incomplete history look complete, so a refusal
        leaves the card untouched instead.

        Returns ``(status, refused_reason, per_user_outcomes)``.
        """
        owners = set(fsrs_rows_by_user) | untrusted_users
        outcomes: dict[str, dict] = {}
        if not apply_fsrs:
            for owner_id in owners:
                outcomes[owner_id] = {
                    "fsrs_status": "not_requested",
                    "fsrs_replayed": False,
                    "fsrs_refused_reason": None,
                }
            return "not_requested", None, outcomes

        replayed = 0
        refused_reason = None
        for owner_id in untrusted_users:
            outcomes[owner_id] = {
                "fsrs_status": "refused",
                "fsrs_replayed": False,
                "fsrs_refused_reason": "incomplete_evidence",
            }
        if untrusted_users:
            refused_reason = "incomplete_evidence"

        for owner_id, rows in fsrs_rows_by_user.items():
            if owner_id in untrusted_users:
                continue
            ok, reason = QuestionRepository._replay_fsrs_on_conn(conn, owner_id, question_id, rows, fsrs)
            if ok:
                replayed += 1
                outcomes[owner_id] = {
                    "fsrs_status": "completed",
                    "fsrs_replayed": True,
                    "fsrs_refused_reason": None,
                }
            else:
                outcomes[owner_id] = {
                    "fsrs_status": "refused",
                    "fsrs_replayed": False,
                    "fsrs_refused_reason": reason,
                }
                if refused_reason is None:
                    refused_reason = reason

        total = len(owners)
        if total == 0:
            return "not_applicable", None, outcomes
        if replayed == total:
            return "completed", None, outcomes
        if replayed == 0:
            return "refused", refused_reason, outcomes
        return "partial", refused_reason, outcomes

    def list_current_adjudications(self, user_id: str, question_id: str) -> List[dict]:
        """Current interpretations of this user's attempts on the question.

        Always scoped to the authenticated user: an editor who refreshes the
        whole question learns nothing about other learners from this endpoint.
        These are current interpretations, never the historical score.
        """
        with transaction(self.db_path) as conn:
            access = conn.execute(
                """SELECT 1 FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                raise PermissionError("user has no access to this question bank")
            rows = conn.execute(
                """SELECT ca.attempt_id, ca.user_id, ca.question_id, ca.based_on_question_version_id,
                          ca.current_correctness, ca.current_score_ratio,
                          ca.previous_correctness_at_time, ca.reason, ca.adjudicated_at,
                          a.correctness AS correctness_at_time, a.created_at AS attempt_at
                   FROM current_adjudications ca
                   JOIN answer_attempts a ON a.id = ca.attempt_id
                   WHERE ca.question_id = ? AND ca.user_id = ?
                   ORDER BY a.created_at ASC, a.rowid ASC""",
                (question_id, user_id),
            ).fetchall()
            return [dict(row) for row in rows]

    @staticmethod
    def _recompute_learning_state_on_conn(conn, user_id: str, question_id: str, bank_id: str, rows: list[dict]) -> bool:
        """Rebuild current wrong state from the effective correctness sequence.

        ``rows`` already carries the current interpretation of every attempt
        that participates in personal learning state, ordered by real time.
        Historical attempts are the input; nothing here writes them.
        """
        before = conn.execute(
            "SELECT mistake_count, consecutive_correct, mastery_status, is_cleared FROM learning_records WHERE user_id = ? AND question_id = ?",
            (user_id, question_id),
        ).fetchone()
        before_mistake = conn.execute(
            "SELECT mistake_count, consecutive_correct, is_cleared FROM mistake_records WHERE user_id = ? AND question_id = ?",
            (user_id, question_id),
        ).fetchone()

        mistakes = 0
        consecutive = 0
        for row in rows:
            corr = row["correctness"]
            if corr == "CORRECT":
                consecutive += 1
            elif corr in {"INCORRECT", "PARTIAL"}:
                consecutive = 0
                mistakes += 1
        cleared = int(consecutive >= 2)
        last_mastery = rows[-1]["mastery_status"] if rows else "UNSEEN"

        after = (mistakes, consecutive, last_mastery, cleared)
        changed = (
            before is None
            or (int(before["mistake_count"]), int(before["consecutive_correct"]), before["mastery_status"], int(before["is_cleared"])) != after
        )

        if rows:
            conn.execute(
                """INSERT INTO learning_records(user_id, question_id, mistake_count, consecutive_correct, mastery_status, is_cleared, last_attempt_at)
                   VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                   ON CONFLICT(user_id, question_id) DO UPDATE SET
                     mistake_count=excluded.mistake_count,
                     consecutive_correct=excluded.consecutive_correct,
                     mastery_status=excluded.mastery_status,
                     is_cleared=excluded.is_cleared""",
                (user_id, question_id, mistakes, consecutive, last_mastery, cleared),
            )

            if mistakes > 0:
                conn.execute(
                    """INSERT INTO mistake_records(
                         user_id, question_id, bank_id, mistake_count, consecutive_correct, is_cleared, last_review_at
                       ) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                       ON CONFLICT(user_id, question_id) DO UPDATE SET
                         bank_id=excluded.bank_id,
                         mistake_count=excluded.mistake_count,
                         consecutive_correct=excluded.consecutive_correct,
                         is_cleared=excluded.is_cleared,
                         updated_at=CURRENT_TIMESTAMP""",
                    (user_id, question_id, bank_id, mistakes, consecutive, int(cleared or mistakes == 0)),
                )
            else:
                conn.execute(
                    """UPDATE mistake_records SET mistake_count = 0, consecutive_correct = ?, is_cleared = 1, updated_at = CURRENT_TIMESTAMP
                       WHERE user_id = ? AND question_id = ?""",
                    (consecutive, user_id, question_id),
                )
        else:
            conn.execute(
                """UPDATE mistake_records SET mistake_count = 0, consecutive_correct = 0, is_cleared = 1, updated_at = CURRENT_TIMESTAMP
                   WHERE user_id = ? AND question_id = ?""",
                (user_id, question_id),
            )
            conn.execute(
                """UPDATE learning_records SET mistake_count = 0, consecutive_correct = 0, is_cleared = 1
                   WHERE user_id = ? AND question_id = ?""",
                (user_id, question_id),
            )

        if before_mistake is not None:
            after_mistake = conn.execute(
                "SELECT mistake_count, consecutive_correct, is_cleared FROM mistake_records WHERE user_id = ? AND question_id = ?",
                (user_id, question_id),
            ).fetchone()
            if after_mistake is not None and (
                int(before_mistake["mistake_count"]), int(before_mistake["consecutive_correct"]), int(before_mistake["is_cleared"])
            ) != (int(after_mistake["mistake_count"]), int(after_mistake["consecutive_correct"]), int(after_mistake["is_cleared"])):
                changed = True
        return changed

    @staticmethod
    def _replay_fsrs_on_conn(conn, user_id: str, question_id: str, rows: list[dict], fsrs) -> tuple[bool, str | None]:
        """Replay the real attempt sequence from its pre-attempt snapshots.

        Every participating attempt is validated before anything is written, so
        a refusal leaves the card byte-identical. Never substitutes the current
        time for a historical one and never invents a rating: the user's own
        ratings are the only review events that exist.

        Reasons are stable: ``no_attempts``, ``missing_attempt_time``,
        ``missing_card_snapshot``, ``no_rated_attempts``, ``missing_fsrs_rating``,
        ``invalid_fsrs_rating``, ``invalid_card_snapshot``.
        """
        if not rows:
            return False, "no_attempts"

        timed: list[tuple[datetime, int, dict]] = []
        for index, row in enumerate(rows):
            raw_time = row.get("created_at")
            if not raw_time:
                return False, "missing_attempt_time"
            try:
                attempt_time = datetime.fromisoformat(str(raw_time).replace("Z", "+00:00"))
            except (TypeError, ValueError):
                return False, "missing_attempt_time"
            if attempt_time.tzinfo is None:
                attempt_time = attempt_time.replace(tzinfo=timezone.utc)
            timed.append((attempt_time, int(row.get("attempt_rowid") or index), row))

        if any(row.get("fsrs_rating") is None for _time, _rowid, row in timed):
            # No rated attempt at all is a different fact from a partially rated
            # history; report the more specific one when it applies.
            if all(row.get("fsrs_rating") is None for _time, _rowid, row in timed):
                return False, "no_rated_attempts"
            return False, "missing_fsrs_rating"
        for _time, _rowid, row in timed:
            try:
                rating = int(row["fsrs_rating"])
            except (TypeError, ValueError):
                return False, "invalid_fsrs_rating"
            if rating not in {1, 2, 3, 4}:
                return False, "invalid_fsrs_rating"

        snapshots: dict[str, dict] = {}
        for _time, _rowid, row in timed:
            if not row.get("card_snapshot_json"):
                return False, "missing_card_snapshot"
            try:
                snapshot = json.loads(row["card_snapshot_json"])
            except (TypeError, ValueError):
                return False, "invalid_card_snapshot"
            if not isinstance(snapshot, dict):
                return False, "invalid_card_snapshot"
            # A snapshot that omits the card's own state is not evidence of a
            # pre-attempt baseline; defaulting the missing keys would invent one.
            if not {"state", "stability", "difficulty"} <= set(snapshot):
                return False, "invalid_card_snapshot"
            try:
                state = int(snapshot["state"] or 0)
                stability = float(snapshot["stability"] or 0.0)
                difficulty = float(snapshot["difficulty"] or 5.0)
            except (TypeError, ValueError):
                return False, "invalid_card_snapshot"
            if state < 0 or stability < 0 or not 1.0 <= difficulty <= 10.0:
                return False, "invalid_card_snapshot"
            last_review = None
            if snapshot.get("last_review_at"):
                try:
                    last_review = datetime.fromisoformat(str(snapshot["last_review_at"]).replace("Z", "+00:00"))
                except (TypeError, ValueError):
                    return False, "invalid_card_snapshot"
                if last_review.tzinfo is None:
                    last_review = last_review.replace(tzinfo=timezone.utc)
            snapshots[row["id"]] = {
                "state": state, "stability": stability, "difficulty": difficulty, "last_review": last_review,
            }

        # The chronologically earliest attempt's pre-attempt snapshot is the
        # truthful starting point; every later snapshot is validated above so a
        # corrupted row cannot slip through a partial replay.
        timed.sort(key=lambda entry: (entry[0], entry[1]))
        base = snapshots[timed[0][2]["id"]]
        state = base["state"]
        stability = base["stability"]
        difficulty = base["difficulty"]
        last_review = base["last_review"]

        last_due = None
        last_time = None
        for attempt_time, _rowid, row in timed:
            elapsed = 0.0
            if last_review is not None:
                elapsed = max(0.0, (attempt_time - last_review).total_seconds() / 86400)
            result = fsrs.schedule(
                rating=int(row["fsrs_rating"]), stability=stability,
                difficulty=difficulty, elapsed_days=elapsed, now=attempt_time,
            )
            state, stability, difficulty = result.state, result.stability, result.difficulty
            last_review, last_due, last_time = attempt_time, result.due, attempt_time

        conn.execute(
            """INSERT INTO fsrs_cards(user_id, question_id, state, stability, difficulty, due_at, last_review_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id, question_id) DO UPDATE SET
                 state=excluded.state, stability=excluded.stability,
                 difficulty=excluded.difficulty, due_at=excluded.due_at,
                 last_review_at=excluded.last_review_at""",
            (user_id, question_id, state, stability, difficulty, last_due.isoformat(), last_time.isoformat()),
        )
        return True, None

    @staticmethod
    def _session_records_mistakes_on_conn(conn, session_row) -> tuple[bool, str]:
        """Whether this session participates in personal learning state, and why.

        Uses the policy frozen at session start; see ``recording_policy``. The
        reason is returned because a definite opt-out and an undeterminable
        policy both resolve to ``False`` but mean opposite things to a caller
        recomputing state: the first may be excluded, the second must not be.
        """
        from backend.app.domain.learning.recording_policy import resolve_recording_policy

        def lookup(blueprint_id: str):
            row = conn.execute(
                "SELECT blueprint_json FROM exam_blueprints WHERE id = ?",
                (blueprint_id,),
            ).fetchone()
            if not row:
                return None
            try:
                value = json.loads(row[0] or "{}")
            except (TypeError, ValueError):
                return None
            return value if isinstance(value, dict) else None

        return resolve_recording_policy(
            session_row.get("mode"),
            session_row.get("config_json"),
            session_row.get("blueprint_id"),
            lookup,
        )

    def get_active_conflict(self, question_id: str, user_id: str) -> dict | None:
        with transaction(self.db_path) as conn:
            access = conn.execute(
                """SELECT i.bank_id FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                raise PermissionError("user has no access to this question bank")
            row = conn.execute(
                """SELECT id, question_id, user_id, base_version_number, server_version_number, client_version_number, is_resolved, created_at
                   FROM question_conflicts
                   WHERE question_id = ? AND is_resolved = 0
                   ORDER BY created_at DESC LIMIT 1""",
                (question_id,),
            ).fetchone()
            return dict(row) if row else None

    def resolve_conflict(self, user_id: str, question_id: str, adopt_version_number: int) -> dict:
        with transaction(self.db_path) as conn:
            access = conn.execute(
                """SELECT i.bank_id FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ? AND m.role IN ('ADMIN', 'EDITOR')
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                raise PermissionError("user cannot edit this question")
            archived = conn.execute("SELECT is_deleted FROM questions WHERE id = ?", (question_id,)).fetchone()
            if archived and archived[0]:
                raise ValueError("archived question must be restored before editing")
            if question_id in self._get_active_exam_question_ids(conn):
                raise PermissionError("cannot edit question while exam is active")
            target = conn.execute(
                """SELECT type, stem, options_json, answer, explanation, difficulty, tags_json, chapter_id
                   FROM question_versions WHERE question_id = ? AND version_number = ?""",
                (question_id, adopt_version_number),
            ).fetchone()
            if not target:
                raise LookupError("target version not found")
            current = conn.execute("SELECT COALESCE(MAX(version_number), 0) FROM question_versions WHERE question_id = ?", (question_id,)).fetchone()[0]
            new_version_id = str(uuid.uuid4())
            conn.execute(
                """INSERT INTO question_versions(
                    id, question_id, version_number, type, stem, options_json, answer,
                    explanation, difficulty, tags_json, created_by, chapter_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    new_version_id, question_id, current + 1, target[0], target[1],
                    target[2], target[3], target[4], target[5], target[6], user_id,
                    target[7],
                ),
            )
            # Re-associate knowledge tags
            bank_id = access[0]
            tags = json.loads(target[6] or "[]")
            for tag_name in tags:
                t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (bank_id, tag_name)).fetchone()
                if not t_row:
                    t_id = str(uuid.uuid4())
                    conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (t_id, bank_id, tag_name))
                else:
                    t_id = t_row[0]
                conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (new_version_id, t_id))

            conn.execute(
                """UPDATE question_conflicts
                   SET is_resolved = 1, resolved_version_number = ?, resolved_at = CURRENT_TIMESTAMP
                   WHERE question_id = ? AND is_resolved = 0""",
                (current + 1, question_id),
            )
        return self.get_for_user(question_id, user_id)

    def copy_to_bank(self, user_id: str, source_question_id: str, target_bank_id: str) -> dict:
        """Copy the current content into a new question identity for a bank, preserving chapter and tags."""
        new_question_id = str(uuid.uuid4())
        new_version_id = str(uuid.uuid4())
        with transaction(self.db_path) as conn:
            target = conn.execute(
                "SELECT role FROM question_bank_members WHERE bank_id = ? AND user_id = ?",
                (target_bank_id, user_id),
            ).fetchone()
            source = conn.execute(
                """SELECT qv.type, qv.stem, qv.options_json, qv.answer, qv.explanation,
                          qv.difficulty, qv.tags_json, qv.chapter_id
                   FROM question_versions qv
                   JOIN bank_question_items i ON i.question_id = qv.question_id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE qv.question_id = ?
                     AND qv.version_number = (SELECT MAX(version_number) FROM question_versions WHERE question_id = ?)""",
                (user_id, source_question_id, source_question_id),
            ).fetchone()
            if not target or target[0] not in ("ADMIN", "EDITOR"):
                raise PermissionError("user cannot edit this question bank")
            if not source:
                raise LookupError("source question not found")

            # Check if source chapter exists and match/recreate in target bank if possible
            target_chapter_id = None
            if source[7]:
                src_ch = conn.execute("SELECT name FROM chapters WHERE id = ?", (source[7],)).fetchone()
                if src_ch:
                    tgt_ch = conn.execute("SELECT id FROM chapters WHERE bank_id = ? AND name = ?", (target_bank_id, src_ch[0])).fetchone()
                    if tgt_ch:
                        target_chapter_id = tgt_ch[0]
                    else:
                        target_chapter_id = str(uuid.uuid4())
                        conn.execute("INSERT INTO chapters(id, bank_id, name) VALUES (?, ?, ?)", (target_chapter_id, target_bank_id, src_ch[0]))

            conn.execute("INSERT INTO questions(id, created_by) VALUES (?, ?)", (new_question_id, user_id))
            conn.execute(
                """INSERT INTO question_versions(
                    id, question_id, version_number, type, stem, options_json, answer,
                    explanation, difficulty, tags_json, created_by, chapter_id
                ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (new_version_id, new_question_id, source[0], source[1], source[2], source[3], source[4], source[5], source[6], user_id, target_chapter_id),
            )
            # Copy knowledge tags to target bank
            tags = json.loads(source[6] or "[]")
            for tag_name in tags:
                t_row = conn.execute("SELECT id FROM knowledge_tags WHERE bank_id = ? AND name = ?", (target_bank_id, tag_name)).fetchone()
                if not t_row:
                    t_id = str(uuid.uuid4())
                    conn.execute("INSERT INTO knowledge_tags(id, bank_id, name) VALUES (?, ?, ?)", (t_id, target_bank_id, tag_name))
                else:
                    t_id = t_row[0]
                conn.execute("INSERT OR IGNORE INTO question_tag_items(question_version_id, tag_id) VALUES (?, ?)", (new_version_id, t_id))

            self._insert_bank_question_item(conn, target_bank_id, new_question_id)
        return self.get_for_user(new_question_id, user_id)

    def list_versions(self, question_id: str, user_id: str) -> List[dict]:
        with transaction(self.db_path) as conn:
            rows = conn.execute(
                """SELECT qv.id, qv.question_id, qv.version_number, qv.type, qv.stem,
                          qv.options_json, qv.answer, qv.explanation, qv.difficulty,
                          qv.tags_json, qv.chapter_id, qv.created_by, qv.created_at
                   FROM question_versions qv
                   JOIN bank_question_items i ON i.question_id = qv.question_id
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                   WHERE qv.question_id = ? ORDER BY qv.version_number ASC""",
                (user_id, question_id),
            ).fetchall()
            active_qids = self._get_active_exam_question_ids(conn, user_id)
            is_active_exam = question_id in active_qids
            values = []
            for row in rows:
                value = dict(row)
                value["options"] = json.loads(value.pop("options_json"))
                value["tags"] = json.loads(value.pop("tags_json"))
                if is_active_exam:
                    value["answer"] = ""
                    value["explanation"] = ""
                values.append(value)
            return values

    def delete_version(self, user_id: str, question_id: str, version_id: str) -> dict:
        """Delete one non-current history version.

        Current versions, versions referenced by answer attempts, and versions of
        questions locked by an active exam are protected. The whole check and the
        delete run in one transaction.
        """
        with transaction(self.db_path) as conn:
            access = conn.execute(
                """SELECT i.bank_id FROM bank_question_items i
                   JOIN question_bank_members m ON m.bank_id = i.bank_id AND m.user_id = ?
                     AND m.role IN ('ADMIN', 'EDITOR')
                   WHERE i.question_id = ? LIMIT 1""",
                (user_id, question_id),
            ).fetchone()
            if not access:
                if not conn.execute("SELECT 1 FROM questions WHERE id = ?", (question_id,)).fetchone():
                    raise LookupError("question not found")
                raise PermissionError("user cannot edit this question")

            question_row = conn.execute(
                "SELECT is_deleted FROM questions WHERE id = ?", (question_id,)
            ).fetchone()
            if question_row and question_row[0]:
                raise ValueError("archived question must be restored before editing")

            row = conn.execute(
                "SELECT id, version_number FROM question_versions WHERE id = ? AND question_id = ?",
                (version_id, question_id),
            ).fetchone()
            if not row:
                raise LookupError("version not found")

            latest = conn.execute(
                "SELECT MAX(version_number) FROM question_versions WHERE question_id = ?",
                (question_id,),
            ).fetchone()
            if latest and row["version_number"] == latest[0]:
                raise ValueError("current version cannot be deleted")

            if question_id in self._get_active_exam_question_ids(conn, user_id):
                raise PermissionError("cannot edit question while exam is active")

            if conn.execute(
                "SELECT 1 FROM answer_attempts WHERE question_version_id = ? LIMIT 1",
                (version_id,),
            ).fetchone():
                raise ValueError("version is referenced by answer attempts")

            conn.execute("DELETE FROM question_versions WHERE id = ?", (version_id,))
            conn.execute(
                """INSERT INTO audit_logs(id, user_id, action, entity_type, entity_id, details_json)
                   VALUES (?, ?, 'QUESTION_VERSION_DELETED', 'QUESTION', ?, ?)""",
                (
                    str(uuid.uuid4()),
                    user_id,
                    question_id,
                    json.dumps({"version_id": version_id, "version_number": row["version_number"]}, ensure_ascii=False),
                ),
            )
            return {
                "question_id": question_id,
                "version_id": version_id,
                "version_number": row["version_number"],
                "deleted": True,
            }
