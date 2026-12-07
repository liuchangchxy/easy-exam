"""§9: the two-step rating stays a live mutation; history stays immutable.

Phase 1 keeps the production flow in which the learner first submits an answer
and then confirms an FSRS rating. That rating is an explicit, latest-only
mutation of the attempt's own feedback field. It must not be confused with the
historical record:

- the two-step request changes only the latest attempt's ``fsrs_rating`` and
  reschedules the card from that attempt's pre-attempt snapshot (no stacking);
- a stale/offline replay of an older rated attempt never mutates history, the
  card, or a newer current adjudication;
- rating the latest attempt after a refresh does not erase the adjudication, and
  a later refresh still replays from the real snapshots and ratings;
- repeated identical rating requests are idempotent (the card does not advance
  twice);
- a refresh never rewrites any historical ``fsrs_rating``.
"""
import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timezone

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
        self.db_path = f"{self.temp_dir.name}/p4_two_step.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("two_step_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Two-step Bank"})["id"]
        self.question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Two-step question",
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

    def _session(self):
        return self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[self.question["id"]],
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

    def _attempt(self, attempt_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return dict(conn.execute(
                "SELECT fsrs_rating, card_snapshot_json, correctness FROM answer_attempts WHERE id = ?",
                (attempt_id,),
            ).fetchone())

    def _ratings(self):
        with sqlite3.connect(self.db_path) as conn:
            return [row[0] for row in conn.execute(
                "SELECT fsrs_rating FROM answer_attempts WHERE question_id = ? ORDER BY created_at ASC, rowid ASC",
                (self.question["id"],),
            )]


class TwoStepRatingTests(_Base):
    def test_second_request_updates_the_latest_attempt_and_schedules_from_its_snapshot(self):
        session = self._session()
        first = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A",
        )
        self.assertEqual(first["correctness"], "CORRECT")
        self.assertIsNone(first["fsrs_rating"], "第一步只落作答事实，不伪造用户评级")
        self.assertIsNone(self._card(), "未确认评级时不得推进卡片")

        second = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=3,
        )
        self.assertTrue(second["duplicate"])
        self.assertEqual(second["id"], first["id"], "第二步必须落在同一条最新作答上")
        self.assertEqual(second["fsrs_rating"], 3)
        self.assertEqual(self._attempt(first["id"])["fsrs_rating"], 3)

        card = self._card()
        self.assertIsNotNone(card)
        self.assertIsNotNone(card["last_review_at"])
        # Scheduled from the pre-attempt snapshot (a fresh card), not stacked
        # on a second review.
        snapshot = json.loads(self._attempt(first["id"])["card_snapshot_json"])
        self.assertEqual(snapshot["stability"], 0.0)
        self.assertEqual(snapshot["state"], 0)

    def test_repeated_rating_requests_do_not_advance_the_card_twice(self):
        session = self._session()
        self.practice_service.submit_attempt(self.user_id, session["id"], self.question["id"], "A")
        self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=3,
        )
        once = self._card()
        self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=3,
        )
        self.assertEqual(self._card(), once, "重复的评级确认不得二次推进卡片")
        self.assertEqual(self._ratings(), [3])

    def test_rating_a_latest_attempt_after_a_refresh_keeps_the_adjudication(self):
        session = self._session()
        first = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
        )
        self.assertEqual(first["correctness"], "INCORRECT")

        v2 = self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Two-step question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        refreshed = self.questions.refresh_learning_state(
            self.user_id, self.question["id"], expected_question_version_id=v2["version_id"],
        )
        self.assertTrue(refreshed["changed_adjudications"])
        adjudications_before = self.questions.list_current_adjudications(self.user_id, self.question["id"])
        self.assertEqual(adjudications_before[0]["current_correctness"], "CORRECT")

        # The learner confirms a rating on the latest attempt afterwards. The
        # historical correctness stays INCORRECT and the current interpretation
        # is a separate fact that the rating does not touch.
        rated = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B", fsrs_rating=1,
        )
        self.assertTrue(rated["duplicate"])
        self.assertEqual(self._attempt(first["id"])["correctness"], "INCORRECT")
        self.assertEqual(
            self.questions.list_current_adjudications(self.user_id, self.question["id"]),
            adjudications_before,
        )

    def test_stale_offline_replay_after_an_adjudication_leaves_everything_intact(self):
        session = self._session()
        stale = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B", client_attempt_id="offline-old",
        )
        newer = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", client_attempt_id="online-new",
        )
        self.assertEqual(newer["correctness"], "CORRECT")

        v2 = self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Two-step question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        self.questions.refresh_learning_state(
            self.user_id, self.question["id"], expected_question_version_id=v2["version_id"],
        )
        adjudications_before = self.questions.list_current_adjudications(self.user_id, self.question["id"])
        card_before = self._card()
        ratings_before = self._ratings()

        replay = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
            client_attempt_id="offline-old", fsrs_rating=1,
        )
        self.assertEqual(replay["replayed_attempt_id"], stale["id"])
        self.assertEqual(self._ratings(), ratings_before, "过期重放不得改写历史评级")
        self.assertEqual(self._card(), card_before, "过期重放不得回滚卡片")
        self.assertEqual(
            self.questions.list_current_adjudications(self.user_id, self.question["id"]),
            adjudications_before,
        )


class HistoryRatingImmutabilityTests(_Base):
    def test_refresh_never_rewrites_historical_ratings(self):
        session = self._session()
        first = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B", fsrs_rating=1,
        )
        second = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=3,
        )
        ratings_before = self._ratings()
        snapshots_before = [
            self._attempt(attempt["id"])["card_snapshot_json"] for attempt in (first, second)
        ]

        v2 = self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Two-step question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        self.questions.refresh_learning_state(
            self.user_id, self.question["id"], apply_fsrs=True,
            expected_question_version_id=v2["version_id"],
        )

        self.assertEqual(self._ratings(), ratings_before, "刷新不得改写用户的历史评级")
        self.assertEqual(
            [self._attempt(attempt["id"])["card_snapshot_json"] for attempt in (first, second)],
            snapshots_before,
            "刷新不得改写历史作答的前置快照",
        )

    def test_legacy_backfill_is_evidence_backed_and_one_shot(self):
        """A pre-snapshot attempt gets a snapshot only when the card proves the baseline."""
        from datetime import timedelta

        session = self._session()
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=3,
        )
        created_at = self._attempt(attempt["id"])
        with sqlite3.connect(self.db_path) as conn:
            # Simulate a legacy row that predates snapshot persistence but was
            # already scheduled: the card's last_review_at equals this attempt.
            conn.execute(
                "UPDATE answer_attempts SET card_snapshot_json = NULL WHERE id = ?", (attempt["id"],),
            )
            conn.execute(
                "UPDATE fsrs_cards SET last_review_at = (SELECT created_at FROM answer_attempts WHERE id = ?) "
                "WHERE user_id = ? AND question_id = ?",
                (attempt["id"], self.user_id, self.question["id"]),
            )
        card_before = self._card()

        replay = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "A", fsrs_rating=4,
        )
        self.assertTrue(replay["duplicate"])
        # The rating is recorded as the user's feedback, but the card is frozen:
        # it was already scheduled by this attempt and no snapshot proves a
        # pre-attempt baseline, so re-scheduling would double-apply it.
        self.assertEqual(self._attempt(attempt["id"])["fsrs_rating"], 4)
        self.assertIsNone(self._attempt(attempt["id"])["card_snapshot_json"])
        self.assertEqual(self._card(), card_before, "无证据的存量作答不得二次叠加调度")


if __name__ == "__main__":
    unittest.main()
