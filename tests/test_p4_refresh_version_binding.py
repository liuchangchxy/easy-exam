"""§8: a refresh is bound to the version it was shown, inside one transaction.

A user edits the question (v2), then asks to update learning state. If another
edit lands before that request is processed, refreshing under v3 would silently
re-score history under an answer the user never chose. The refresh therefore
carries ``expected_question_version_id`` and the server:

- rejects a version that belongs to another question, is missing, or is an
  unresolved conflict branch;
- rejects a stale version (a newer effective one exists) with a stable
  ``stale_question_version`` error instead of silently using the new one;
- confirms the version and applies adjudications/state in the same transaction,
  so a failure leaves no partial write;
- is idempotent: retrying the same request does not duplicate attempts or
  double-count the state;
- serialises two concurrent refreshes without corrupting or double-counting.
"""
import json
import sqlite3
import tempfile
import threading
import unittest

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import (
    QuestionRepository,
    StaleQuestionVersionError,
)
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_binding.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("binding_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Binding Bank"})["id"]
        self.question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Binding question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "A",
        })
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[self.question["id"]],
        )
        self.attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
        )

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _edit(self, answer):
        return self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Binding question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _refresh(self, version_id, **kwargs):
        return self.questions.refresh_learning_state(
            self.user_id, self.question["id"], expected_question_version_id=version_id, **kwargs,
        )

    def _adjudications(self):
        return self.questions.list_current_adjudications(self.user_id, self.question["id"])

    def _counts(self):
        with sqlite3.connect(self.db_path) as conn:
            return {
                "attempts": conn.execute("SELECT COUNT(*) FROM answer_attempts").fetchone()[0],
                "adjudications": conn.execute("SELECT COUNT(*) FROM current_adjudications").fetchone()[0],
                "learning": conn.execute("SELECT COUNT(*) FROM learning_records").fetchone()[0],
                "audit": conn.execute(
                    "SELECT COUNT(*) FROM audit_logs WHERE action = 'LEARNING_STATE_REFRESHED'"
                ).fetchone()[0],
            }


class VersionBindingTests(_Base):
    def test_refresh_against_the_created_version_succeeds(self):
        v2 = self._edit("B")
        result = self._refresh(v2["version_id"])
        self.assertEqual(result["based_on_version_number"], 2)
        self.assertTrue(result["changed_adjudications"])
        self.assertEqual(self._adjudications()[0]["based_on_question_version_id"], v2["version_id"])

    def test_version_saved_then_a_newer_one_effective_is_rejected_as_stale(self):
        v2 = self._edit("B")
        v3 = self._edit("B")
        with self.assertRaises(StaleQuestionVersionError) as ctx:
            self._refresh(v2["version_id"])
        self.assertEqual(ctx.exception.expected_version_id, v2["version_id"])
        self.assertEqual(ctx.exception.current_version_id, v3["version_id"])
        self.assertEqual(ctx.exception.to_dict()["error"], "stale_question_version")
        # Nothing was written against the stale target.
        self.assertEqual(self._adjudications(), [])
        self.assertEqual(self._counts()["audit"], 0)

        # The safe retry targets the effective version and succeeds.
        retried = self._refresh(v3["version_id"])
        self.assertEqual(retried["based_on_version_number"], 3)

    def test_unresolved_conflict_branch_is_rejected(self):
        v2 = self._edit("B")
        # A second editor saved from the v1 baseline with stale rejection: the
        # server records an unresolved conflict instead of the edit.
        from backend.app.infrastructure.db.repositories.question_repository import VersionConflictError
        with self.assertRaises(VersionConflictError):
            self.questions.create_next_version(self.user_id, self.question["id"], {
                "stem": "Binding question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
                "answer": "A",
                "base_version_number": 1,
                "reject_stale": True,
            })
        # The saved v2 is the effective version and is refreshable.
        ok = self._refresh(v2["version_id"])
        self.assertEqual(ok["based_on_version_number"], 2)

    def test_refresh_rejects_a_missing_or_foreign_version(self):
        v2 = self._edit("B")
        with self.assertRaises(ValueError):
            self._refresh(None)
        with self.assertRaises(ValueError):
            self._refresh("00000000-0000-0000-0000-000000000000")

        other_question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Other",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "a"}, {"key": "B", "content": "b"}],
            "answer": "A",
        })
        with self.assertRaises(ValueError):
            self.questions.refresh_learning_state(
                self.user_id, self.question["id"],
                expected_question_version_id=other_question["version_id"],
            )
        # The correct target still works afterwards.
        self.assertTrue(self._refresh(v2["version_id"])["evaluated_any_attempts"])

    def test_a_failure_rolls_back_every_write(self):
        v2 = self._edit("B")
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """CREATE TRIGGER fail_refresh_audit BEFORE INSERT ON audit_logs
                   WHEN NEW.action = 'LEARNING_STATE_REFRESHED'
                   BEGIN SELECT RAISE(ABORT, 'injected audit failure'); END"""
            )
            conn.commit()
        before = self._counts()
        with self.assertRaises(sqlite3.IntegrityError):
            self._refresh(v2["version_id"])
        after = self._counts()
        self.assertEqual(after, before, "刷新失败必须整体回滚，不能留下半套判定/学习状态")
        self.assertEqual(self._adjudications(), [])

        with sqlite3.connect(self.db_path) as conn:
            conn.execute("DROP TRIGGER fail_refresh_audit")
            conn.commit()
        self.assertTrue(self._refresh(v2["version_id"])["changed_adjudications"])
        self.assertEqual(self._counts()["adjudications"], 1)

    def test_retrying_the_same_refresh_is_idempotent(self):
        v2 = self._edit("B")
        first = self._refresh(v2["version_id"])
        second = self._refresh(v2["version_id"])
        self.assertTrue(first["changed_adjudications"])
        self.assertFalse(second["changed_adjudications"], "重复刷新不得重复产生旧结论")
        self.assertEqual(self._counts()["attempts"], 1)
        self.assertEqual(self._counts()["adjudications"], 1)

    def test_two_concurrent_refreshes_do_not_double_count(self):
        v2 = self._edit("B")
        errors = []

        def run():
            try:
                self._refresh(v2["version_id"])
            except Exception as exc:  # pragma: no cover - surfaced below
                errors.append(exc)

        threads = [threading.Thread(target=run) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(errors, [])
        self.assertEqual(self._counts()["attempts"], 1)
        self.assertEqual(self._counts()["adjudications"], 1)
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            learning = dict(conn.execute(
                "SELECT mistake_count, consecutive_correct FROM learning_records "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            ).fetchone())
        self.assertEqual(learning, {"mistake_count": 0, "consecutive_correct": 1},
                         "并发刷新必须收敛到同一份学习状态，不得重复累加")


class ApiBindingTests(_Base):
    def test_api_returns_409_with_a_retryable_payload_for_a_stale_refresh(self):
        from fastapi.testclient import TestClient
        import os

        original = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        try:
            from backend.app.main import create_app
            app = create_app(self.db_path)
            client = TestClient(app)
            client.post("/api/v1/auth/register", json={"username": "api_binder", "password": "password-123456"})
            token = client.post(
                "/api/v1/auth/login", json={"username": "api_binder", "password": "password-123456"},
            ).json()["token"]
            headers = {"Authorization": f"Bearer {token}"}
            bank = client.post("/api/v1/banks", headers=headers, json={"name": "API binding"}).json()
            question = client.post(f"/api/v1/banks/{bank['id']}/questions", headers=headers, json={
                "stem": "API question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
                "answer": "A",
            }).json()
            v2 = client.put(f"/api/v1/questions/{question['id']}", headers=headers, json={
                "stem": "API question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
                "answer": "B",
            }).json()
            v3 = client.put(f"/api/v1/questions/{question['id']}", headers=headers, json={
                "stem": "API question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
                "answer": "B",
            }).json()

            response = client.post(
                f"/api/v1/questions/{question['id']}/refresh-learning-state", headers=headers,
                json={"apply_fsrs": False, "expected_question_version_id": v2["version_id"]},
            )
            self.assertEqual(response.status_code, 409, response.text)
            detail = response.json()["detail"]
            self.assertEqual(detail["error"], "stale_question_version")
            self.assertEqual(detail["current_question_version_id"], v3["version_id"])

            missing = client.post(
                f"/api/v1/questions/{question['id']}/refresh-learning-state", headers=headers,
                json={"apply_fsrs": False},
            )
            self.assertEqual(missing.status_code, 422, "缺少目标版本必须被请求模型拒绝")
        finally:
            if original is None:
                os.environ.pop("EASYEXAM_SECRET_KEY", None)
            else:
                os.environ["EASYEXAM_SECRET_KEY"] = original


if __name__ == "__main__":
    unittest.main()
