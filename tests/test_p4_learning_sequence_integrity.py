"""§3/§4/§8: one learner's whole event sequence is the unit of acceptance.

These tests do not check one helper in isolation. Each builds a real sequence of
attempts, edits and refreshes for a single learner (or a learner plus an editor)
and asserts the resulting personal state:

- an attempt that can no longer be re-scored is still part of the sequence. If a
  later, compatible attempt is the only row that participates, filtering the
  hard row out makes the remainder look complete and silently clears a mistake
  the learner really made;
- evidence whose provenance is untrustworthy is never partially replayed: the
  learner's state is left untouched and FSRS refuses with ``incomplete_evidence``
  instead of replaying the rows that happen to be convenient;
- a trustworthy attempt that cannot be re-scored is still a real review event,
  so FSRS replays it from its own time, rating and snapshot;
- "latest attempt" for a late rating is the learner's latest on that question
  across sessions, because the FSRS card is keyed by ``(user_id, question_id)``;
- a card already reviewed after an attempt is never rolled back to it;
- the refresh response is scoped to the caller: an editor learns the content
  correction, never whether another learner answered or was re-graded;
- the recording policy fails closed on unreadable or undeterminable input;
- P4 I3: FILL belongs to the subjective family and is never auto-graded.
"""
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.domain.learning.recording_policy import resolve_recording_policy
from backend.app.domain.learning.scoring import score_answer
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository
from backend.app.main import create_app


class _RepositoryCase(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_sequence.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("sequence_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Sequence Bank"})["id"]

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _single(self, answer="A"):
        return self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Sequence question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _answer(self, question, answer, rating=1, session=None):
        # A session handed in by the caller belongs to the test (it may need to
        # stay open for a later late rating), so only the ones started here are
        # closed again. CR-14 then keeps the next standalone answer unblocked.
        owns_session = session is None
        if owns_session:
            session = self.practice_service.start_session(
                self.user_id, self.bank_id, mode="PRACTICE", question_ids=[question["id"]],
            )
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], question["id"], answer, fsrs_rating=rating,
        )
        if owns_session:
            self.practice_service.complete_session(self.user_id, session["id"])
        return attempt

    def _edit(self, question, answer, options=None):
        return self.questions.create_next_version(self.user_id, question["id"], {
            "stem": "Sequence question",
            "type": "SINGLE",
            "options": options or [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _refresh(self, question_id, version_id, apply_fsrs=False):
        return self.questions.refresh_learning_state(
            self.user_id, question_id, apply_fsrs=apply_fsrs,
            expected_question_version_id=version_id,
        )

    def _learning(self, question_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT mistake_count, consecutive_correct, mastery_status FROM learning_records "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, question_id),
            ).fetchone()
            return dict(row) if row else None

    def _attempt(self, attempt_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return dict(conn.execute(
                "SELECT correctness, score_ratio, fsrs_rating, card_snapshot_json "
                "FROM answer_attempts WHERE id = ?",
                (attempt_id,),
            ).fetchone())

    def _card(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT state, stability, difficulty, due_at, last_review_at FROM fsrs_cards "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.question_id),
            ).fetchone()
            return dict(row) if row else None


class IncompleteSequenceTests(_RepositoryCase):
    def test_unreinterpretable_attempt_still_counts_toward_the_wrong_state(self):
        q = self._single(answer="A")
        first = self._answer(q, "B", rating=1)  # wrong under v1

        # v2 replaces the option this attempt picked, so attempt 1 can never be
        # re-scored under any later version; the answer becomes B.
        self._edit(q, "B", options=[{"key": "A", "content": "alpha"}, {"key": "B", "content": "omega"}])
        second = self._answer(q, "B", rating=3)  # correct under v2

        # v3 keeps v2's meaning and only changes the answer: attempt 2 becomes
        # wrong, attempt 1 stays untraceable.
        v3 = self.questions.create_next_version(self.user_id, q["id"], {
            "stem": "Sequence question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "omega"}],
            "answer": "A",
        })

        before = self._learning(q["id"])
        self.assertEqual(before["mistake_count"], 1)
        self.assertEqual(before["consecutive_correct"], 1)

        result = self._refresh(q["id"], v3["version_id"], apply_fsrs=True)

        self.assertTrue(result["incompatible_evidence"])
        self.assertTrue(result["missing_historical_evidence"] is False)
        self.assertTrue(result["evaluated_any_attempts"])
        self.assertTrue(result["changed_adjudications"])
        self.assertTrue(result["wrong_state_changed"])

        after = self._learning(q["id"])
        self.assertEqual(
            after["mistake_count"], 2,
            "不可重新解释的历史错题不得被过滤掉，让剩余证据看起来完整",
        )
        self.assertEqual(after["consecutive_correct"], 0)

        # The historical row itself is still exactly what happened at the time.
        self.assertEqual(self._attempt(first["id"])["correctness"], "INCORRECT")
        self.assertEqual(self._attempt(second["id"])["correctness"], "CORRECT")

        # Both attempts are real review events with their own snapshot, so the
        # replay is complete and must succeed rather than refuse.
        self.assertEqual(result["fsrs_status"], "completed")

    def test_untrusted_provenance_leaves_state_untouched_and_refuses_fsrs(self):
        q = self._single(answer="A")
        attempt = self._answer(q, "B", rating=1)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE answer_attempts SET history_provenance = 'legacy_regrade_suspect' WHERE id = ?",
                (attempt["id"],),
            )
            conn.commit()

        self.question_id = q["id"]
        card_before = self._card()
        learning_before = self._learning(q["id"])
        v2 = self._edit(q, "B")

        result = self._refresh(q["id"], v2["version_id"], apply_fsrs=True)

        self.assertTrue(result["missing_historical_evidence"])
        self.assertFalse(result["incompatible_evidence"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])
        self.assertEqual(result["fsrs_status"], "refused")
        self.assertEqual(result["fsrs_refused_reason"], "incomplete_evidence")
        self.assertFalse(result["fsrs_replayed"])

        self.assertEqual(self._learning(q["id"]), learning_before, "不可信证据不得参与状态推导")
        self.assertEqual(self._card(), card_before, "无法完整回放时卡片必须逐字节不变")
        self.assertEqual(self.questions.list_current_adjudications(self.user_id, q["id"]), [])


class CrossSessionRatingTests(_RepositoryCase):
    def test_an_old_session_cannot_reschedule_over_a_newer_session(self):
        q = self._single(answer="A")
        self.question_id = q["id"]
        old_session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[q["id"]],
        )
        old_attempt = self._answer(q, "A", rating=2, session=old_session)
        self.assertEqual(old_attempt["correctness"], "CORRECT")

        # A newer session (same learner, same question) advances the card. It is
        # created straight through the repository because CR-14 now refuses a
        # second active PRACTICE session from the service: this test is about
        # rating order across sessions, and rows written before the gate (or by
        # a concurrent writer) still have to be handled correctly.
        newer_session = self.practices.create_session(
            self.user_id, self.bank_id, "PRACTICE", 1,
            question_refs=[{
                "question_id": q["id"], "version_id": q["version_id"], "bank_id": self.bank_id,
            }],
        )
        self._answer(q, "A", rating=4, session=newer_session)
        self.practice_service.complete_session(self.user_id, newer_session["id"])
        card_after_newer = self._card()
        self.assertIsNotNone(card_after_newer)

        # The old session is still open and accepts a late rating for its own,
        # older attempt. It must not roll the newer card back.
        late = self.practice_service.submit_attempt(
            self.user_id, old_session["id"], q["id"], "A", fsrs_rating=3,
        )

        self.assertTrue(late["idempotent_replay"])
        self.assertEqual(self._card(), card_after_newer, "旧会话的迟到评级不得覆盖更新的卡片")
        self.assertEqual(self._attempt(old_attempt["id"])["fsrs_rating"], 2, "过期重放不得改写历史评级")

    def test_a_card_reviewed_after_the_attempt_is_not_rolled_back(self):
        q = self._single(answer="A")
        self.question_id = q["id"]
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[q["id"]],
        )
        attempt = self._answer(q, "A", rating=2, session=session)

        # Another path (the exam's completion scheduling) already reviewed the
        # card after this attempt was recorded.
        later = "2099-01-01T00:00:00+00:00"
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE fsrs_cards SET last_review_at = ?, stability = 42.0 WHERE user_id = ? AND question_id = ?",
                (later, self.user_id, q["id"]),
            )
            conn.commit()
        frozen = self._card()

        self.practice_service.submit_attempt(
            self.user_id, session["id"], q["id"], "A", fsrs_rating=3,
        )

        self.assertEqual(self._card(), frozen, "卡片已在作答之后前进，不得回滚到该作答的基准")
        self.assertEqual(self._attempt(attempt["id"])["fsrs_rating"], 3, "评级本身仍记录在该作答上")


class RecordingPolicyFailClosedTests(unittest.TestCase):
    def test_unreadable_session_config_fails_closed(self):
        self.assertEqual(
            resolve_recording_policy("PRACTICE", "{not json"), (False, "unreadable_session_config"),
        )

    def test_corrupt_opt_out_never_becomes_default_on(self):
        # bool("false") is True, so a non-boolean value must not be coerced.
        self.assertEqual(resolve_recording_policy("PRACTICE", json.dumps({"record_mistakes": "false"})),
                         (False, "session_config"))
        self.assertEqual(resolve_recording_policy("PRACTICE", json.dumps({"record_mistakes": 0})),
                         (False, "invalid_session_config"))
        self.assertEqual(resolve_recording_policy("PRACTICE", json.dumps({"record_mistakes": "maybe"})),
                         (False, "invalid_session_config"))

    def test_unknown_mode_fails_closed(self):
        self.assertEqual(resolve_recording_policy("TYPO", "{}"), (False, "unknown_session_mode"))

    def test_weak_is_a_learning_status_not_a_session_mode(self):
        # P4 has never defined a WEAK session mode: weakness is a mastery/flag
        # state. Treating the word as an unknown mode is the fail-closed answer;
        # weak reviews start as FSRS sessions.
        self.assertEqual(resolve_recording_policy("WEAK", "{}"), (False, "unknown_session_mode"))

    def test_known_modes_and_exam_defaults_still_record(self):
        for mode in ("PRACTICE", "ALL", "ELIMINATION", "MISTAKE", "FSRS"):
            self.assertEqual(resolve_recording_policy(mode, "{}"), (True, "practice_default"))
        self.assertEqual(resolve_recording_policy("EXAM", "{}"), (True, "exam_default"))

    def test_corrupt_blueprint_fails_closed(self):
        self.assertEqual(
            resolve_recording_policy("EXAM", "{}", "bp", lambda _id: ["not", "a", "dict"]),
            (False, "blueprint_unreadable"),
        )
        self.assertEqual(
            resolve_recording_policy("EXAM", "{}", "bp", lambda _id: {"record_mistakes": "maybe"}),
            (False, "invalid_blueprint_config"),
        )


class FillIsSubjectiveTests(_RepositoryCase):
    def test_fill_is_never_auto_scored(self):
        scored = score_answer("FILL", "北京", "北京")
        self.assertFalse(scored["is_objective"])
        self.assertEqual(scored["correctness"], "UNANSWERED")
        self.assertEqual(scored["mastery_status"], "UNSEEN")
        self.assertEqual(scored["score_ratio"], 0.0)

    def test_fill_attempt_creates_no_mistake_or_card_and_is_not_revisited(self):
        fill = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "首都？", "type": "FILL", "options": [], "answer": "北京",
        })
        self.question_id = fill["id"]
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[fill["id"]],
        )
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], fill["id"], "北京",
        )
        self.assertEqual(attempt["correctness"], "UNANSWERED")
        self.assertFalse(attempt["is_objective"])
        self.assertIsNone(self._card(), "主观题族不得进入 FSRS")
        with sqlite3.connect(self.db_path) as conn:
            mistakes = conn.execute(
                "SELECT COUNT(*) FROM mistake_records WHERE user_id = ? AND question_id = ?",
                (self.user_id, fill["id"]),
            ).fetchone()[0]
        self.assertEqual(mistakes, 0, "主观题族不得进入错题集")

        # A reference-answer change cannot re-score an ungraded answer either.
        before = self._learning(fill["id"])
        v2 = self.questions.create_next_version(self.user_id, fill["id"], {
            "stem": "首都？", "type": "FILL", "options": [], "answer": "北京市",
        })
        result = self._refresh(fill["id"], v2["version_id"])
        self.assertTrue(result["incompatible_evidence"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertEqual(self.questions.list_current_adjudications(self.user_id, fill["id"]), [])
        self.assertEqual(self._learning(fill["id"]), before)

    def test_fill_neither_counts_as_an_objective_attempt_nor_raises_accuracy(self):
        fill = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "首都？", "type": "FILL", "options": [], "answer": "北京",
        })
        objective = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "2+2=?",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "4"}, {"key": "B", "content": "5"}],
            "answer": "A",
        })
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="EXAM", total_questions=2,
            question_ids=[fill["id"], objective["id"]],
        )
        self.practice_service.submit_attempt(self.user_id, session["id"], fill["id"], "北京")
        self.practice_service.submit_attempt(self.user_id, session["id"], objective["id"], "A")
        report = self.practice_service.complete_session(self.user_id, session["id"])

        self.assertEqual(report["objective_total"], 1, "客观题分母只能包含可自动判分的题型")
        self.assertEqual(report["accuracy"], 100.0)
        # BR-313: a subjective answer that was produced but never auto-graded
        # is reported as UNGRADED, distinct from a blank (UNANSWERED).
        self.assertEqual(report["answers"][fill["id"]]["correctness"], "UNGRADED")

        summary = self.practices.summary(self.user_id)
        self.assertEqual(summary["attempts"], 1, "主观题族不得拉低客观正确率统计")


class RefreshPrivacyTests(unittest.TestCase):
    """The refresh endpoint must not leak another learner's personal state."""

    def setUp(self):
        self._orig_secret = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        self.temp_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = str(Path(self.temp_dir.name) / "easyexam-privacy.db")
        self.app = create_app(self.db_path)
        self.client = TestClient(self.app)

    def tearDown(self):
        if self._orig_secret is not None:
            os.environ["EASYEXAM_SECRET_KEY"] = self._orig_secret
        else:
            os.environ.pop("EASYEXAM_SECRET_KEY", None)
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _register(self, username):
        self.client.post("/api/v1/auth/register", json={"username": username, "password": "password-123456"})
        token = self.client.post(
            "/api/v1/auth/login", json={"username": username, "password": "password-123456"},
        ).json()["token"]
        return {"Authorization": f"Bearer {token}"}

    def test_editor_never_learns_whether_a_learner_answered_or_was_regraded(self):
        teacher = self._register("privacy_teacher")
        student = self._register("privacy_student")
        bank = self.client.post("/api/v1/banks", headers=teacher, json={"name": "隐私题库"}).json()
        question = self.client.post(
            f"/api/v1/banks/{bank['id']}/questions", headers=teacher,
            json={
                "stem": "隐私题", "type": "SINGLE",
                "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}],
                "answer": "A",
            },
        ).json()
        self.client.post(
            f"/api/v1/banks/{bank['id']}/members", headers=teacher,
            json={"username": "privacy_student", "role": "MEMBER"},
        )

        session = self.client.post(
            "/api/v1/practice/sessions", headers=student,
            json={"bank_id": bank["id"], "mode": "PRACTICE", "question_ids": [question["id"]]},
        ).json()
        attempt = self.client.post(
            f"/api/v1/practice/sessions/{session['id']}/attempts", headers=student,
            json={"question_id": question["id"], "user_answer": "B"},
        ).json()
        self.assertEqual(attempt["correctness"], "INCORRECT")

        updated = self.client.put(
            f"/api/v1/questions/{question['id']}", headers=teacher,
            json={
                "stem": "隐私题", "type": "SINGLE",
                "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}],
                "answer": "B",
            },
        )
        self.assertEqual(updated.status_code, 200)

        refresh = self.client.post(
            f"/api/v1/questions/{question['id']}/refresh-learning-state", headers=teacher,
            json={"apply_fsrs": False, "expected_question_version_id": updated.json()["version_id"]},
        )
        self.assertEqual(refresh.status_code, 200)
        body = refresh.json()
        self.assertEqual(body["based_on_version_number"], 2)
        self.assertFalse(body["evaluated_any_attempts"], "编辑者不得得知他人是否作答")
        self.assertFalse(body["changed_adjudications"], "编辑者不得得知他人判定是否变化")
        self.assertFalse(body["wrong_state_changed"], "编辑者不得得知他人错题状态是否变化")
        self.assertEqual(body["fsrs_status"], "not_requested")
        self.assertNotIn("per_user", body)

        # The learner's own state really did change; only the learner can read it.
        own = self.client.get(
            f"/api/v1/questions/{question['id']}/current-adjudications", headers=student,
        ).json()
        self.assertEqual(len(own), 1)
        self.assertEqual(own[0]["current_correctness"], "CORRECT")
        self.assertEqual(
            self.client.get(
                f"/api/v1/questions/{question['id']}/current-adjudications", headers=teacher,
            ).json(),
            [],
        )


if __name__ == "__main__":
    unittest.main()
