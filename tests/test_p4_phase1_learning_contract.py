"""P4 Phase 1: immutable history and current-learning-state contract.

These tests pin the formal domain rules that Phase 1 lands:

- T4: the current wrong state is recomputed from the effective correctness
  sequence (consecutive-correct clearing), never by rewriting attempts;
- T5: an FSRS replay uses the real attempt timestamps, never "today";
- T6/T7: a replay with missing evidence fails closed with a stable reason while
  the current wrong state still updates;
- T9: no question-edit path silently mutates historical attempts.
"""
import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository
from backend.app.infrastructure.learning.fsrs_adapter import FSRS5


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/test_p4_phase1.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("phase1_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Phase1 Bank"})["id"]

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _question(self, answer="A", bank_id=None, owner_id=None):
        return self.bank_service.create_question(owner_id or self.user_id, bank_id or self.bank_id, {
            "stem": "Phase1 question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            "answer": answer,
        })

    def _attempt(self, question_id, user_answer, user_id=None, rating=None):
        user_id = user_id or self.user_id
        # CR-14: every attempt in these tests is its own practice run; close it
        # so the next one for the same learner is not blocked as a conflict.
        session = self.practice_service.start_session(
            user_id, self.bank_id, mode="PRACTICE", question_ids=[question_id],
        )
        attempt = self.practice_service.submit_attempt(
            user_id, session["id"], question_id, user_answer, fsrs_rating=rating,
        )
        self.practice_service.complete_session(user_id, session["id"])
        return attempt

    def _change_answer(self, question_id, answer, user_id=None):
        return self.questions.create_next_version(user_id or self.user_id, question_id, {
            "stem": "Phase1 question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            "answer": answer,
        })

    def _current_version_id(self, question_id, user_id=None):
        return self.questions.get_for_user(question_id, user_id or self.user_id)["version_id"]

    def _refresh(self, user_id, question_id, version_id, apply_fsrs=False):
        return self.questions.refresh_learning_state(
            user_id, question_id, apply_fsrs=apply_fsrs,
            expected_question_version_id=version_id,
        )

    def _row(self, sql, params):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(sql, params).fetchone()
            return dict(row) if row is not None else None

    def _attempt_rows(self, question_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return [dict(r) for r in conn.execute(
                "SELECT id, correctness, score_ratio, fsrs_rating, card_snapshot_json, created_at "
                "FROM answer_attempts WHERE question_id = ? ORDER BY created_at ASC, rowid ASC",
                (question_id,),
            ).fetchall()]


class WrongStateRecomputeTests(_Base):
    def test_t4_consecutive_correct_clears_the_wrong_state_without_touching_attempts(self):
        q = self._question(answer="A")
        # Two historical attempts answered "B": both INCORRECT under version 1.
        self._attempt(q["id"], "B")
        self._attempt(q["id"], "B")

        learning_before = self._row(
            "SELECT mistake_count, consecutive_correct, is_cleared FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )
        self.assertEqual(learning_before["mistake_count"], 2)
        self.assertEqual(learning_before["consecutive_correct"], 0)
        attempts_before = self._attempt_rows(q["id"])

        self._change_answer(q["id"], "B")
        result = self._refresh(self.user_id, q["id"], self._current_version_id(q["id"]))

        self.assertTrue(result["evaluated_any_attempts"])
        self.assertTrue(result["changed_adjudications"])
        self.assertTrue(result["wrong_state_changed"])

        # Both attempts are now correct under the current answer, so the formal
        # consecutive-correct rule clears the current wrong state.
        learning_after = self._row(
            "SELECT mistake_count, consecutive_correct, is_cleared FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )
        self.assertEqual(learning_after["mistake_count"], 0)
        self.assertEqual(learning_after["consecutive_correct"], 2)
        self.assertEqual(learning_after["is_cleared"], 1)

        mistake_after = self._row(
            "SELECT mistake_count, consecutive_correct, is_cleared FROM mistake_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )
        self.assertEqual(mistake_after["mistake_count"], 0)
        self.assertEqual(mistake_after["is_cleared"], 1)

        # T1: the historical attempts themselves are byte-for-byte unchanged.
        attempts_after = self._attempt_rows(q["id"])
        self.assertEqual(attempts_after, attempts_before)
        for row in attempts_after:
            self.assertEqual(row["correctness"], "INCORRECT")
            self.assertEqual(row["score_ratio"], 0.0)

        # Each changed attempt carries its own CurrentAdjudication.
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            adjudications = [dict(r) for r in conn.execute(
                "SELECT attempt_id, current_correctness, previous_correctness_at_time "
                "FROM current_adjudications WHERE question_id = ?",
                (q["id"],),
            ).fetchall()]
        self.assertEqual(len(adjudications), 2)
        for adjudication in adjudications:
            self.assertEqual(adjudication["current_correctness"], "CORRECT")
            self.assertEqual(adjudication["previous_correctness_at_time"], "INCORRECT")


class FsrsReplayTests(_Base):
    def _rated_attempt_aged(self, question_id, days_ago, rating=3):
        attempt = self._attempt(question_id, "A", rating=rating)
        when = (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat()
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE answer_attempts SET created_at = ? WHERE id = ?", (when, attempt["id"]),
            )
        return attempt, when

    def test_t5_replay_uses_real_attempt_time_not_today(self):
        q = self._question(answer="A")
        attempt, when = self._rated_attempt_aged(q["id"], days_ago=60, rating=3)

        result = self._refresh(
            self.user_id, q["id"], self._current_version_id(q["id"]), apply_fsrs=True,
        )
        self.assertTrue(result["fsrs_replayed"])
        self.assertIsNone(result["fsrs_refused_reason"])

        card = self._row(
            "SELECT stability, difficulty, due_at, last_review_at FROM fsrs_cards WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )
        replayed_at = datetime.fromisoformat(card["last_review_at"].replace("Z", "+00:00"))
        self.assertEqual(replayed_at, datetime.fromisoformat(when))

        # A "today" replay would schedule the first review days from now. The
        # truthful replay schedules it from the real attempt time, 60 days back.
        today_replay = FSRS5().schedule(
            rating=3, stability=0.0, difficulty=5.0, elapsed_days=0.0,
            now=datetime.now(timezone.utc),
        )
        due = datetime.fromisoformat(card["due_at"].replace("Z", "+00:00"))
        self.assertLess(due, today_replay.due, "复习到期时间必须基于真实作答时间，而不是今天")
        self.assertLess(due, datetime.now(timezone.utc))

    def test_t6_missing_card_snapshot_refuses_replay_but_updates_wrong_state(self):
        q = self._question(answer="A")
        self._attempt(q["id"], "B", rating=1)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("UPDATE answer_attempts SET card_snapshot_json = NULL WHERE question_id = ?", (q["id"],))

        self._change_answer(q["id"], "B")
        result = self._refresh(
            self.user_id, q["id"], self._current_version_id(q["id"]), apply_fsrs=True,
        )

        self.assertFalse(result["fsrs_replayed"])
        self.assertEqual(result["fsrs_refused_reason"], "missing_card_snapshot")
        # The current wrong state still updated from the new answer.
        self.assertTrue(result["wrong_state_changed"])
        learning = self._row(
            "SELECT mistake_count, consecutive_correct FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )
        self.assertEqual(learning["mistake_count"], 0)
        self.assertEqual(learning["consecutive_correct"], 1)

    def test_t7_missing_attempt_time_refuses_replay(self):
        q = self._question(answer="A")
        self._attempt(q["id"], "A", rating=3)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("UPDATE answer_attempts SET created_at = '' WHERE question_id = ?", (q["id"],))

        result = self._refresh(
            self.user_id, q["id"], self._current_version_id(q["id"]), apply_fsrs=True,
        )
        self.assertFalse(result["fsrs_replayed"])
        self.assertEqual(result["fsrs_refused_reason"], "missing_attempt_time")

    def test_replay_refuses_when_no_attempt_was_rated(self):
        q = self._question(answer="A")
        self._attempt(q["id"], "A", rating=None)

        result = self._refresh(
            self.user_id, q["id"], self._current_version_id(q["id"]), apply_fsrs=True,
        )
        self.assertFalse(result["fsrs_replayed"])
        self.assertEqual(result["fsrs_refused_reason"], "no_rated_attempts")


class HistoryMutationGuardTests(_Base):
    def test_t9_question_edit_never_mutates_history_even_with_legacy_flags(self):
        q = self._question(answer="A")
        attempt = self._attempt(q["id"], "B")
        attempts_before = self._attempt_rows(q["id"])
        learning_before = self._row(
            "SELECT mistake_count, consecutive_correct, is_cleared FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q["id"]),
        )

        self.questions.create_next_version(self.user_id, q["id"], {
            "stem": "Phase1 question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            "answer": "B",
            "regrade_history": True,
            "apply_fsrs": True,
        })

        self.assertEqual(self._attempt_rows(q["id"]), attempts_before)
        self.assertEqual(
            self._row(
                "SELECT mistake_count, consecutive_correct, is_cleared FROM learning_records WHERE user_id = ? AND question_id = ?",
                (self.user_id, q["id"]),
            ),
            learning_before,
        )
        self.assertIsNone(self._row(
            "SELECT * FROM current_adjudications WHERE attempt_id = ?", (attempt["id"],),
        ))
        self.assertIsNone(self._row(
            "SELECT * FROM audit_logs WHERE entity_id = ? AND action = 'QUESTION_REGRADED'", (q["id"],),
        ))


class RefreshPermissionTests(_Base):
    """§2: personal learning data stays private across every read path."""

    def _add(self, username, role):
        self.auth.register(username, "Password123")
        member_id = self.users.get_by_username(username)["id"]
        self.banks.add_member(self.bank_id, self.user_id, username, role)
        return member_id

    def test_editor_and_members_each_read_only_their_own_adjudications(self):
        editor_id = self._add("phase1_editor", "EDITOR")
        member_id = self._add("phase1_member", "MEMBER")
        former_id = self._add("phase1_former", "MEMBER")

        q = self._question(answer="A")
        self._attempt(q["id"], "B")                    # A: owner
        self._attempt(q["id"], "B", user_id=editor_id)  # B: editor
        self._attempt(q["id"], "B", user_id=member_id)  # C: member
        self._attempt(q["id"], "B", user_id=former_id)  # D: member, later removed

        # Losing bank access must not delete D's historical learning assets.
        self.banks.remove_member(self.bank_id, self.user_id, former_id)
        self.assertTrue(self._attempt_rows(q["id"]))
        self.assertIsNotNone(self._row(
            "SELECT * FROM learning_records WHERE user_id = ? AND question_id = ?",
            (former_id, q["id"]),
        ))

        self._change_answer(q["id"], "B")
        version_id = self._current_version_id(q["id"])

        # C (member) and D (no access) cannot trigger a correction.
        with self.assertRaises(PermissionError):
            self._refresh(member_id, q["id"], version_id)
        with self.assertRaises(PermissionError):
            self._refresh(former_id, q["id"], version_id)

        # The owner refreshes everyone's interpretation on the question.
        result = self._refresh(self.user_id, q["id"], version_id)
        self.assertTrue(result["evaluated_any_attempts"])
        # The response carries booleans only: no learner counts, no identities.
        for key in ("evaluated_any_attempts", "changed_adjudications", "wrong_state_changed",
                    "incompatible_evidence", "missing_historical_evidence"):
            self.assertIsInstance(result[key], bool, key)

        # Every reader sees their own adjudication and nobody else's.
        for reader_id in (self.user_id, editor_id, member_id):
            view = self.questions.list_current_adjudications(reader_id, q["id"])
            self.assertEqual(len(view), 1)
            self.assertEqual(view[0]["user_id"], reader_id)

        # D lost bank access: no read path is open, and D's history is intact.
        with self.assertRaises(PermissionError):
            self.questions.list_current_adjudications(former_id, q["id"])
        self.assertEqual(len(self._attempt_rows(q["id"])), 4)

        # The editor can refresh too, and still learns nothing about others.
        editor_result = self._refresh(editor_id, q["id"], self._current_version_id(q["id"], editor_id))
        self.assertTrue(editor_result["evaluated_any_attempts"])
        self.assertEqual(len(self.questions.list_current_adjudications(editor_id, q["id"])), 1)
        self.assertEqual(len(self.questions.list_current_adjudications(self.user_id, q["id"])), 1)


if __name__ == "__main__":
    unittest.main()
