"""§6: FSRS evidence is validated per attempt; a refusal leaves the card byte-identical.

A replay rebuilds a learner's review card from the real attempt sequence and the
pre-attempt snapshots. Every participating attempt must carry:

- a parseable submission time (the real one, never "now");
- a structurally valid pre-attempt snapshot (``{}``, invalid JSON, a non-object,
  missing ``state``/``stability``/``difficulty``, or out-of-range numerics are
  refused rather than defaulted);
- a legal rating (1..4) that the user actually gave;
- a provable learning-record policy and version compatibility with the
  historical question type.

When any attempt fails, nothing is written: the card remains byte-identical and
the reason is a stable key. The current wrong state may still update, because
that is derived from the answer change, not from FSRS.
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


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_evidence.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("evidence_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Evidence Bank"})["id"]
        self.question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Evidence question",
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

    def _answer(self, answer, rating=1):
        # CR-14: one active PRACTICE session per learner. Each answer here is a
        # complete standalone practice run, so it is closed before the next one
        # starts instead of leaving an unfinished session behind.
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[self.question["id"]],
        )
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], answer, fsrs_rating=rating,
        )
        self.practice_service.complete_session(self.user_id, session["id"])
        return attempt

    def _edit_answer(self, answer="B"):
        return self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Evidence question",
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

    def _card(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT state, stability, difficulty, due_at, last_review_at FROM fsrs_cards "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            ).fetchone()
            return dict(row) if row else None

    def _learning(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT mistake_count, consecutive_correct FROM learning_records "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            ).fetchone()
            return dict(row) if row else None

    def _freeze_card(self):
        """Force the stored card off its truthful value so any write is visible."""
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE fsrs_cards SET state = 0, stability = 99.0, difficulty = 5.0, "
                "due_at = NULL, last_review_at = NULL WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question["id"]),
            )

    def _mutate_attempt(self, attempt_id, **values):
        assignments = ", ".join(f"{key} = ?" for key in values)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                f"UPDATE answer_attempts SET {assignments} WHERE id = ?",
                (*values.values(), attempt_id),
            )

    def _assert_refused(self, reason, *, wrong_state_still_updates=True,
                        expected_learning=None):
        card_before = self._card()
        self.assertIsNotNone(card_before)
        self._freeze_card()
        frozen = self._card()
        self._edit_answer("B")
        result = self._refresh(apply_fsrs=True)

        self.assertFalse(result["fsrs_replayed"])
        self.assertEqual(result["fsrs_refused_reason"], reason)
        self.assertEqual(result["fsrs_status"], "refused")
        self.assertEqual(self._card(), frozen, "拒绝重放后卡片必须逐字节不变")
        if wrong_state_still_updates:
            self.assertTrue(result["wrong_state_changed"], "当前错题状态仍应随答案变化更新")
            self.assertEqual(
                self._learning(),
                expected_learning or {"mistake_count": 0, "consecutive_correct": 1},
            )
        return result


class SnapshotEvidenceTests(_Base):
    def test_empty_object_snapshot_is_refused(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], card_snapshot_json="{}")
        self._assert_refused("invalid_card_snapshot")

    def test_invalid_json_snapshot_is_refused(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], card_snapshot_json="invalid-json")
        self._assert_refused("invalid_card_snapshot")

    def test_snapshot_missing_the_card_state_is_refused(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], card_snapshot_json=json.dumps({"stability": 1.0, "difficulty": 5.0}))
        self._assert_refused("invalid_card_snapshot")

    def test_snapshot_with_illegal_numerics_is_refused(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], card_snapshot_json=json.dumps({
            "state": 2, "stability": -1.0, "difficulty": 5.0,
        }))
        self._assert_refused("invalid_card_snapshot")

    def test_corrupted_second_snapshot_refuses_the_whole_replay(self):
        """A valid first snapshot must not let a corrupted later one slip through."""
        first = self._answer("B", rating=1)
        self._mutate_attempt(first["id"], card_snapshot_json=json.dumps({
            "state": 0, "stability": 0.0, "difficulty": 5.0,
        }))
        second = self._answer("A", rating=3)
        self._mutate_attempt(second["id"], card_snapshot_json=json.dumps({"state": 1}))
        # Under the edit, the first (B) attempt is current-correct and the
        # second (A) one current-incorrect: state follows that sequence.
        self._assert_refused(
            "invalid_card_snapshot",
            expected_learning={"mistake_count": 1, "consecutive_correct": 0},
        )


class TimeAndRatingEvidenceTests(_Base):
    def test_unparseable_attempt_time_is_refused(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], created_at="not-a-time")
        self._assert_refused("missing_attempt_time")

    def test_invalid_rating_is_refused(self):
        attempt = self._answer("B", rating=1)
        with sqlite3.connect(self.db_path) as conn:
            # The CHECK constraint normally guards this; a legacy import can
            # still carry an illegal value, so the replay must validate too.
            conn.execute("PRAGMA ignore_check_constraints = ON")
            conn.execute("UPDATE answer_attempts SET fsrs_rating = 9 WHERE id = ?", (attempt["id"],))
            conn.commit()
        self._assert_refused("invalid_fsrs_rating")

    def test_missing_rating_on_a_partially_rated_history_is_refused(self):
        first = self._answer("B", rating=1)
        second = self._answer("A", rating=3)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("UPDATE answer_attempts SET fsrs_rating = NULL WHERE id = ?", (second["id"],))
        self._assert_refused(
            "missing_fsrs_rating",
            expected_learning={"mistake_count": 1, "consecutive_correct": 0},
        )

    def test_multiple_attempts_with_distinct_real_times_replay_in_chronological_order(self):
        first = self._answer("B", rating=1)  # wrong at the time
        second = self._answer("A", rating=3)  # correct at the time
        times = [
            (datetime.now(timezone.utc) - timedelta(days=20)).isoformat(),
            (datetime.now(timezone.utc) - timedelta(days=5)).isoformat(),
        ]
        for attempt, when in zip((first, second), times):
            self._mutate_attempt(attempt["id"], created_at=when)

        result = self._refresh(apply_fsrs=True)
        self.assertTrue(result["fsrs_replayed"], result)
        card = self._card()
        # last_review_at is the *second* (latest) attempt's real time, never now.
        self.assertEqual(
            datetime.fromisoformat(card["last_review_at"].replace("Z", "+00:00")),
            datetime.fromisoformat(times[1]),
        )
        self.assertGreater(card["stability"], 0.0)

    def test_chronological_order_uses_parsed_times_not_lexicographic_strings(self):
        """``2026-09-30T23:00-05:00`` sorts before ``2026-10-01T00:00Z`` as text
        yet is the later instant; ordering must parse the offset, not compare
        the strings."""
        first = self._answer("B", rating=1)
        second = self._answer("A", rating=3)
        # The *later* attempt is the one whose string sorts first.
        self._mutate_attempt(first["id"], created_at="2026-10-01T00:00:00+00:00")
        self._mutate_attempt(second["id"], created_at="2026-09-30T23:00:00-05:00")

        result = self._refresh(apply_fsrs=True)
        self.assertTrue(result["fsrs_replayed"], result)
        card = self._card()
        self.assertEqual(
            datetime.fromisoformat(card["last_review_at"].replace("Z", "+00:00")),
            datetime.fromisoformat("2026-09-30T23:00:00-05:00"),
            "重放必须按解析后的真实时间排序，而不是字符串字典序",
        )


class InsufficientEvidenceStateTests(_Base):
    def test_adjudication_and_wrong_state_still_update_when_fsrs_refuses(self):
        attempt = self._answer("B", rating=1)
        self._mutate_attempt(attempt["id"], card_snapshot_json="invalid-json")
        result = self._assert_refused("invalid_card_snapshot", wrong_state_still_updates=True)
        self.assertTrue(result["changed_adjudications"])
        adjudications = self.questions.list_current_adjudications(self.user_id, self.question["id"])
        self.assertEqual(len(adjudications), 1)
        self.assertEqual(adjudications[0]["current_correctness"], "CORRECT")

    def test_partial_replay_status_when_one_learner_refuses(self):
        other_id = self.auth.register("evidence_other", "Password123")["id"]
        self.banks.add_member(self.bank_id, self.user_id, "evidence_other", "MEMBER")

        # This learner has complete evidence; the other one's snapshot is broken.
        self._answer("A", rating=1)
        session = self.practice_service.start_session(
            other_id, self.bank_id, mode="PRACTICE", question_ids=[self.question["id"]],
        )
        other_attempt = self.practice_service.submit_attempt(
            other_id, session["id"], self.question["id"], "A", fsrs_rating=1,
        )
        self._mutate_attempt(other_attempt["id"], card_snapshot_json="{}")

        self._edit_answer("B")
        result = self._refresh(apply_fsrs=True)
        self.assertEqual(result["fsrs_status"], "partial")
        self.assertEqual(result["fsrs_refused_reason"], "invalid_card_snapshot")
        self.assertFalse(result["fsrs_replayed"])


if __name__ == "__main__":
    unittest.main()
