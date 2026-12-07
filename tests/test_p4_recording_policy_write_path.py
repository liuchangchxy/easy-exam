"""PR #99 收口: the recording policy must govern every learning-state write path.

Two regressions are pinned here:

- ``save_attempt``'s ``sqlite3.IntegrityError`` recovery branch settles a raced
  duplicate through ``_settle_duplicate_attempt``. It must pass the same
  arguments as the normal replay path — ``global_latest`` included — or the
  recovery itself raises ``TypeError`` and the learner's retry is lost;
- a session whose recording policy cannot be determined is *not* an opt-out.
  Filtering its evidence out of a refresh would make the remaining sequence look
  complete, so the learner's state is left untouched and FSRS refuses. Only a
  determinate opt-out may be excluded, and it reports ``not_applicable``.

The write path and the replay-settlement path must honour the same policy: the
attempt row and the session's own answers are session facts and are always
written; learning records, mistake state, cards and learning events are gated.
"""
import json
import sqlite3
import tempfile
import unittest
from unittest import mock

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_write_path.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("write_path_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Write Path Bank"})["id"]
        self.question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Write path question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "A",
        })

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _session(self, record_mistakes=None):
        return self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE",
            question_ids=[self.question["id"]], record_mistakes=record_mistakes,
        )

    def _submit(self, session, answer, **kwargs):
        return self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], answer, **kwargs,
        )

    def _edit_answer(self, answer):
        return self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Write path question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _refresh(self, apply_fsrs=True):
        latest = self.questions.get_for_user(self.question["id"], self.user_id)["version_id"]
        return self.questions.refresh_learning_state(
            self.user_id, self.question["id"], apply_fsrs=apply_fsrs,
            expected_question_version_id=latest,
        )

    def _corrupt_session_config(self, session):
        """Make the frozen policy snapshot unreadable, as a legacy row might be."""
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE practice_sessions SET config_json = ? WHERE id = ?",
                ("{not json", session["id"]),
            )
            conn.commit()

    def _counts(self):
        with sqlite3.connect(self.db_path) as conn:
            return {
                "attempts": conn.execute(
                    "SELECT COUNT(*) FROM answer_attempts WHERE question_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
                "adjudications": conn.execute(
                    "SELECT COUNT(*) FROM current_adjudications WHERE question_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
                "learning": conn.execute(
                    "SELECT COUNT(*) FROM learning_records WHERE question_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
                "mistakes": conn.execute(
                    "SELECT COUNT(*) FROM mistake_records WHERE question_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
                "cards": conn.execute(
                    "SELECT COUNT(*) FROM fsrs_cards WHERE question_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
                "events": conn.execute(
                    "SELECT COUNT(*) FROM learning_events "
                    "WHERE event_type = 'ANSWER_ATTEMPTED' AND aggregate_id = ?",
                    (self.question["id"],),
                ).fetchone()[0],
            }

    def _learning(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT mistake_count, consecutive_correct, mastery_status, is_cleared "
                "FROM learning_records WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            ).fetchone()
            return dict(row) if row else None

    def _card(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT state, stability, difficulty, due_at, last_review_at "
                "FROM fsrs_cards WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            ).fetchone()
            return dict(row) if row else None

    def _attempt(self, attempt_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return dict(conn.execute(
                "SELECT fsrs_rating, mistake_cause, correctness FROM answer_attempts WHERE id = ?",
                (attempt_id,),
            ).fetchone())

    def _session_answers(self, session_id):
        with sqlite3.connect(self.db_path) as conn:
            raw = conn.execute(
                "SELECT answers_json FROM practice_sessions WHERE id = ?", (session_id,),
            ).fetchone()[0]
        return json.loads(raw or "{}")


class IntegrityErrorRecoveryTests(_Base):
    def test_raced_duplicate_settles_through_the_recovery_branch(self):
        session = self._session()
        first = self._submit(session, "A", client_attempt_id="client-key-1")
        self.assertEqual(first["correctness"], "CORRECT")
        self.assertIsNone(self._card(), "第一步只落作答事实，不伪造用户评级")

        # Simulate the race the recovery branch exists for: the pre-insert
        # lookup no longer sees the row (another writer inserted it between the
        # check and our insert), so the deterministic id collides.
        with mock.patch.object(self.practices, "_find_replay_attempt", return_value=None):
            retry = self._submit(
                session, "A", fsrs_rating=3, mistake_cause="careless",
                client_attempt_id="client-key-1",
            )

        self.assertTrue(retry["duplicate"])
        self.assertTrue(retry["idempotent_replay"])
        self.assertEqual(retry["id"], first["id"], "竞争重放必须收敛到同一条作答")
        self.assertEqual(self._counts()["attempts"], 1)

        # The settlement ran with the real global latest attempt: the rating
        # and cause land on it and the card is scheduled from its snapshot.
        stored = self._attempt(first["id"])
        self.assertEqual(stored["fsrs_rating"], 3)
        self.assertEqual(stored["mistake_cause"], "careless")
        self.assertIsNotNone(self._card(), "恢复分支必须像正常重放一样按快照调度卡片")

    def test_recovery_branch_honours_a_session_that_opted_out(self):
        session = self._session(record_mistakes=False)
        first = self._submit(session, "A", client_attempt_id="opt-out-key")

        with mock.patch.object(self.practices, "_find_replay_attempt", return_value=None):
            retry = self._submit(
                session, "A", fsrs_rating=3, mistake_cause="careless",
                client_attempt_id="opt-out-key",
            )

        self.assertTrue(retry["idempotent_replay"])
        # The rating is a fact of the attempt itself; the card is learning state.
        self.assertEqual(self._attempt(first["id"])["fsrs_rating"], 3)
        self.assertIsNone(self._card(), "不记录学习结果的会话不得在恢复分支调度卡片")
        self.assertEqual(self._counts()["mistakes"], 0)
        self.assertEqual(self._counts()["events"], 0)


class ReplaySettlementPolicyTests(_Base):
    def test_second_step_rating_on_an_opted_out_session_schedules_no_card(self):
        session = self._session(record_mistakes=False)
        first = self._submit(session, "A")
        second = self._submit(session, "A", fsrs_rating=3)

        self.assertTrue(second["duplicate"])
        self.assertEqual(second["id"], first["id"])
        self.assertEqual(self._attempt(first["id"])["fsrs_rating"], 3, "评级本身仍记录在该作答上")
        self.assertIsNone(self._card(), "重放结算同样受会话记录策略约束")
        self.assertEqual(self._counts()["learning"], 0)


class DeterminateOptOutTests(_Base):
    def test_practice_opt_out_is_excluded_and_reports_not_applicable(self):
        session = self._session(record_mistakes=False)
        self._submit(session, "B")

        self.assertEqual(self._counts()["attempts"], 1, "作答事实必须保留")
        self.assertEqual(self._counts()["learning"], 0)
        self.assertEqual(self._counts()["mistakes"], 0)
        self.assertEqual(self._counts()["cards"], 0)
        self.assertEqual(self._counts()["events"], 0)

        self._edit_answer("B")
        result = self._refresh()

        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])
        self.assertFalse(result["missing_historical_evidence"], "明确不记录不是证据缺失")
        self.assertEqual(result["fsrs_status"], "not_applicable")
        self.assertEqual(self._counts()["adjudications"], 0)
        self.assertEqual(self._counts()["learning"], 0)
        self.assertEqual(self._counts()["cards"], 0)


class UndeterminablePolicyTests(_Base):
    def test_refresh_leaves_state_untouched_and_refuses_fsrs(self):
        session = self._session()
        self._submit(session, "B")
        self.assertEqual(self._counts()["learning"], 1)
        self.assertEqual(self._counts()["mistakes"], 1)

        learning_before = self._learning()
        card_before = self._card()
        self.assertIsNotNone(card_before)

        # The session snapshot can no longer be read, so the policy cannot be
        # determined. That is not an opt-out: dropping the row would make the
        # remaining sequence look complete.
        self._corrupt_session_config(session)
        self._edit_answer("B")
        result = self._refresh()

        self.assertTrue(result["missing_historical_evidence"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])
        self.assertEqual(result["fsrs_status"], "refused")
        self.assertEqual(result["fsrs_refused_reason"], "incomplete_evidence")
        self.assertFalse(result["fsrs_replayed"])

        self.assertEqual(self._learning(), learning_before, "不可判定策略不得参与状态推导")
        self.assertEqual(self._card(), card_before, "无法判定证据时必须拒绝回放，卡片逐字节不变")
        self.assertEqual(self.questions.list_current_adjudications(self.user_id, self.question["id"]), [])

    def test_write_path_fails_closed_but_keeps_the_attempt(self):
        session = self._session()
        self._corrupt_session_config(session)

        attempt = self._submit(session, "B")

        self.assertEqual(attempt["correctness"], "INCORRECT")
        counts = self._counts()
        self.assertEqual(counts["attempts"], 1, "作答与报告是会话事实，必须保留")
        self.assertEqual(counts["learning"], 0, "不可判定策略不得写入学习记录")
        self.assertEqual(counts["mistakes"], 0)
        self.assertEqual(counts["cards"], 0)
        self.assertEqual(counts["events"], 0)
        self.assertEqual(self._session_answers(session["id"])[self.question["id"]]["correctness"], "INCORRECT")


if __name__ == "__main__":
    unittest.main()
