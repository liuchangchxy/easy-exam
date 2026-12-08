"""§5: evaluate at the time, not from today's data.

The Attempt's ``evaluator_at_time`` records the evaluator KIND that produced the
correctness when the answer was submitted. It is not a timestamp and must never
be fabricated from ``created_at``. These tests pin:

- a fresh objective attempt records ``AUTO_RULE``; a fresh subjective attempt
  records ``UNGRADED`` (an ungraded answer is not an automatic judgement);
- upgrading a database stopped at 23 records ``UNKNOWN_LEGACY`` for historical
  rows and backfills ``session_mode`` from the session;
- a database that already applied the first, wrong migration 24 (which stored
  ``created_at`` in ``evaluator_at_time``) is normalised by 25 without inventing
  a historical evaluator;
- a legacy regrade-polluted row is marked ``legacy_regrade_suspect`` at
  migration time and never participates in a safe re-interpretation.
"""
import json
import sqlite3
import tempfile
import unittest

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import (
    MIGRATIONS,
    _split_sql_statements,
    get_connection,
    migrate,
)
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository


USER = "legacy-user"
BANK = "legacy-bank"
Q1 = "legacy-question-1"
Q2 = "legacy-question-2"
Q3 = "legacy-question-3"
V1 = "legacy-version-1"
V2 = "legacy-version-2"
V3 = "legacy-version-3"
S1 = "legacy-session-1"
A1 = "legacy-attempt-1"
A2 = "legacy-attempt-2"
A3 = "legacy-attempt-3"
SINGLE_OPTIONS = json.dumps([{"key": "A", "content": "A"}, {"key": "B", "content": "B"}])


def _build_database(path: str, up_to: int) -> None:
    conn = get_connection(path)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        )
        for version in sorted(MIGRATIONS):
            if version > up_to:
                break
            conn.execute("BEGIN IMMEDIATE")
            for statement in _split_sql_statements(MIGRATIONS[version]):
                conn.execute(statement)
            conn.execute("INSERT INTO schema_migrations(version) VALUES (?)", (version,))
            conn.commit()
        conn.execute("INSERT INTO users(id, username, password_hash) VALUES (?, ?, ?)", (USER, "legacy", "hash"))
        conn.execute("INSERT INTO question_banks(id, name, created_by) VALUES (?, ?, ?)", (BANK, "旧题库", USER))
        conn.execute(
            "INSERT INTO question_bank_members(bank_id, user_id, role) VALUES (?, ?, 'ADMIN')",
            (BANK, USER),
        )
        for qid, vid in ((Q1, V1), (Q2, V2), (Q3, V3)):
            conn.execute("INSERT INTO questions(id, created_by) VALUES (?, ?)", (qid, USER))
            conn.execute(
                """INSERT INTO question_versions(id, question_id, version_number, type, stem, options_json, answer, created_by)
                   VALUES (?, ?, 1, 'SINGLE', ?, ?, 'A', ?)""",
                (vid, qid, f"legacy stem {qid}", SINGLE_OPTIONS, USER),
            )
            conn.execute(
                "INSERT INTO bank_question_items(question_id, bank_id) VALUES (?, ?)", (qid, BANK),
            )
        conn.execute(
            "INSERT INTO practice_sessions(id, user_id, bank_id, mode) VALUES (?, ?, ?, 'PRACTICE')",
            (S1, USER, BANK),
        )
        conn.execute(
            """INSERT INTO answer_attempts(
                   id, user_id, session_id, bank_id, question_id, question_version_id,
                   user_answer_json, correctness, mastery_status, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INCORRECT', 'WEAK', '2026-02-01 10:00:00')""",
            (A1, USER, S1, BANK, Q1, V1, json.dumps("B")),
        )
        conn.execute(
            """INSERT INTO answer_attempts(
                   id, user_id, session_id, bank_id, question_id, question_version_id,
                   user_answer_json, correctness, mastery_status, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INCORRECT', 'WEAK', '2026-02-02 10:00:00')""",
            (A2, USER, S1, BANK, Q2, V2, json.dumps("B")),
        )
        # A1 predates the audit row; A3 was submitted after the retired regrade.
        conn.execute(
            """INSERT INTO answer_attempts(
                   id, user_id, session_id, bank_id, question_id, question_version_id,
                   user_answer_json, correctness, mastery_status, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CORRECT', 'MASTERED', '2026-02-05 10:00:00')""",
            (A3, USER, S1, BANK, Q3, V3, json.dumps("B")),
        )
        conn.execute(
            """INSERT INTO audit_logs(id, user_id, action, entity_type, entity_id, created_at)
               VALUES ('audit-regrade', ?, 'QUESTION_REGRADED', 'QUESTION', ?, '2026-02-06 00:00:00')""",
            (USER, Q3),
        )
        conn.commit()
    finally:
        conn.close()


class EvaluatorAtTimeTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/evaluator.db"

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def test_fresh_objective_attempt_records_auto_rule_and_subjective_records_ungraded(self):
        migrate(self.db_path)
        users = UserRepository(self.db_path)
        user_sessions = UserSessionRepository(self.db_path)
        banks = BankRepository(self.db_path)
        questions = QuestionRepository(self.db_path)
        practices = PracticeRepository(self.db_path)
        auth = AuthService(users, user_sessions)
        bank_service = BankService(banks, questions)
        practice_service = PracticeService(practices, questions, banks)

        user_id = auth.register("evaluator_owner", "Password123")["id"]
        bank_id = bank_service.create_bank(user_id, {"name": "evaluator"})["id"]
        objective = bank_service.create_question(user_id, bank_id, {
            "stem": "objective",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            "answer": "A",
        })
        subjective = bank_service.create_question(user_id, bank_id, {
            "stem": "subjective",
            "type": "SHORT_ANSWER",
            "options": [],
            "answer": "参考答案",
        })
        # CR-14: only one PRACTICE session may be active per learner. Each
        # question here is its own standalone run, so the first is closed before
        # the second starts.
        objective_session = practice_service.start_session(
            user_id, bank_id, mode="PRACTICE", question_ids=[objective["id"]],
        )
        objective_attempt = practice_service.submit_attempt(
            user_id, objective_session["id"], objective["id"], "B",
        )
        practice_service.complete_session(user_id, objective_session["id"])

        subjective_session = practice_service.start_session(
            user_id, bank_id, mode="PRACTICE", question_ids=[subjective["id"]],
        )
        subjective_attempt = practice_service.submit_attempt(
            user_id, subjective_session["id"], subjective["id"], "我的回答",
        )

        with sqlite3.connect(self.db_path) as conn:
            rows = dict(conn.execute("SELECT id, evaluator_at_time FROM answer_attempts").fetchall())
        self.assertEqual(rows[objective_attempt["id"]], "AUTO_RULE")
        self.assertEqual(
            rows[subjective_attempt["id"]], "UNGRADED",
            "未评分的主观题必须记录为 UNGRADED，不能伪装成 AUTO_RULE",
        )

    def test_upgrade_from_23_records_unknown_legacy_without_fabricating_evaluator(self):
        _build_database(self.db_path, up_to=23)
        migrate(self.db_path)

        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            version = conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
            rows = {row["id"]: dict(row) for row in conn.execute(
                "SELECT id, evaluator_at_time, session_mode, history_provenance, created_at FROM answer_attempts"
            )}
        self.assertEqual(version, max(MIGRATIONS))
        for attempt_id in (A1, A2, A3):
            self.assertEqual(rows[attempt_id]["evaluator_at_time"], "UNKNOWN_LEGACY")
            # created_at is a separate fact and stays untouched.
            self.assertTrue(rows[attempt_id]["created_at"].startswith("2026-02-0"))
            self.assertEqual(rows[attempt_id]["session_mode"], "PRACTICE")
        self.assertIsNone(rows[A1]["history_provenance"], "审计日志之前的作答未被污染")
        self.assertEqual(rows[A3]["history_provenance"], "legacy_regrade_suspect")

    def test_upgrade_normalises_a_database_that_already_applied_the_wrong_24(self):
        """The unmerged 24 briefly wrote created_at; 25 must correct it, not guess."""
        _build_database(self.db_path, up_to=23)
        # Reproduce the state a database upgraded with the first, wrong 24 has.
        conn = get_connection(self.db_path)
        try:
            conn.execute("ALTER TABLE answer_attempts ADD COLUMN evaluator_at_time TEXT")
            conn.execute("ALTER TABLE answer_attempts ADD COLUMN session_mode TEXT")
            conn.execute("ALTER TABLE answer_attempts ADD COLUMN history_provenance TEXT")
            conn.execute(
                "CREATE TABLE current_adjudications ("
                "attempt_id TEXT PRIMARY KEY REFERENCES answer_attempts(id) ON DELETE CASCADE,"
                "user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"
                "question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,"
                "based_on_question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE RESTRICT,"
                "current_correctness TEXT NOT NULL,"
                "current_score_ratio REAL NOT NULL DEFAULT 0,"
                "previous_correctness_at_time TEXT NOT NULL,"
                "reason TEXT NOT NULL DEFAULT 'ANSWER_CHANGED',"
                "adjudicated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
            )
            conn.execute(
                "UPDATE answer_attempts SET evaluator_at_time = created_at, session_mode = 'PRACTICE'"
            )
            conn.execute("INSERT INTO schema_migrations(version) VALUES (24)")
            conn.commit()
        finally:
            conn.close()

        migrate(self.db_path)

        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            version = conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
            values = {row[0] for row in conn.execute("SELECT evaluator_at_time FROM answer_attempts")}
        self.assertEqual(version, max(MIGRATIONS))
        self.assertEqual(values, {"UNKNOWN_LEGACY"}, "时间戳不得冒充评估者；已存在的 24 库必须被安全修正")

    def test_legacy_regrade_polluted_attempt_is_never_silently_reinterpreted(self):
        _build_database(self.db_path, up_to=23)
        migrate(self.db_path)

        questions = QuestionRepository(self.db_path)
        questions.create_next_version(USER, Q3, {
            "stem": f"legacy stem {Q3}",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            "answer": "B",
        })
        with sqlite3.connect(self.db_path) as conn:
            version_id = conn.execute(
                "SELECT id FROM question_versions WHERE question_id = ? ORDER BY version_number DESC LIMIT 1",
                (Q3,),
            ).fetchone()[0]
        result = questions.refresh_learning_state(
            USER, Q3, expected_question_version_id=version_id,
        )

        self.assertTrue(result["missing_historical_evidence"])
        self.assertFalse(result["changed_adjudications"])
        self.assertEqual(questions.list_current_adjudications(USER, Q3), [])
        with sqlite3.connect(self.db_path) as conn:
            stored = conn.execute(
                "SELECT correctness FROM answer_attempts WHERE id = ?", (A3,),
            ).fetchone()[0]
        self.assertEqual(stored, "CORRECT", "疑似被旧重判改写的作答不得被再次改写")

    def test_migration_24_and_25_both_kept_a_working_schema(self):
        _build_database(self.db_path, up_to=23)
        migrate(self.db_path)
        conn = get_connection(self.db_path)
        try:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(answer_attempts)")}
            tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        finally:
            conn.close()
        self.assertTrue({"evaluator_at_time", "session_mode", "history_provenance"} <= columns)
        self.assertIn("current_adjudications", tables)


if __name__ == "__main__":
    unittest.main()
