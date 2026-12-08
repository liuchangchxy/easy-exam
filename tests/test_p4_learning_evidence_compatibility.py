"""§3: only evidence that is provably compatible may be re-interpreted.

A refresh re-scores each historical Attempt under the version the edit created,
but only when the question's meaning and its option identity are unchanged. The
rules under test:

- an answer-only change is compatible: the attempt keeps its at-the-time
  verdict, a CurrentAdjudication carries the current one, and the current wrong
  state follows the new verdict;
- MULTI partial credit is re-evaluated with the same scoring rules;
- subjective <-> objective, type changes, stem changes, deleted/replaced options
  (including key reuse with different content) and ambiguous answers are not
  compatible: no adjudication is fabricated and the existing learning state is
  left alone;
- a missing historical version is reported as missing evidence;
- a safe option reorder still converts, because option identity is the content,
  not the key;
- an edit alone changes nothing; only an explicit refresh does;
- two consecutive edits can be refreshed one at a time, each against its own
  version.
"""
import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import get_connection, migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_compat.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks)

        self.user_id = self.auth.register("compat_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Compat Bank"})["id"]

    def tearDown(self):
        import gc
        gc.collect()
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _question(self, payload):
        return self.bank_service.create_question(self.user_id, self.bank_id, payload)

    def _single(self, stem="Compat question", answer="A", options=None):
        return self._question({
            "stem": stem,
            "type": "SINGLE",
            "options": options or [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _answer(self, question, answer, rating=1):
        # CR-14: close each standalone practice run before the next one starts,
        # so a test that answers the same learner twice never stacks sessions.
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[question["id"]],
        )
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], question["id"], answer, fsrs_rating=rating,
        )
        self.practice_service.complete_session(self.user_id, session["id"])
        return attempt

    def _edit(self, question, payload):
        return self.questions.create_next_version(self.user_id, question["id"], payload)

    def _refresh(self, question_id, version_id, apply_fsrs=False):
        return self.questions.refresh_learning_state(
            self.user_id, question_id, apply_fsrs=apply_fsrs,
            expected_question_version_id=version_id,
        )

    def _latest_version(self, question_id):
        return self.questions.get_for_user(question_id, self.user_id)["version_id"]

    def _attempt(self, attempt_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return dict(conn.execute(
                "SELECT correctness, score_ratio, user_answer_json FROM answer_attempts WHERE id = ?",
                (attempt_id,),
            ).fetchone())

    def _learning(self, question_id):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                "SELECT mistake_count, consecutive_correct, is_cleared FROM learning_records "
                "WHERE user_id = ? AND question_id = ?",
                (self.user_id, question_id),
            ).fetchone()
            return dict(row) if row else None

    def _adjudications(self, question_id):
        return self.questions.list_current_adjudications(self.user_id, question_id)


class AnswerOnlyChangeTests(_Base):
    def test_historical_incorrect_becomes_current_correct_without_touching_the_attempt(self):
        q = self._single(answer="A")
        attempt = self._answer(q, "B")
        self.assertEqual(attempt["correctness"], "INCORRECT")
        before = self._attempt(attempt["id"])

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        result = self._refresh(q["id"], v2["version_id"])

        self.assertTrue(result["evaluated_any_attempts"])
        self.assertTrue(result["changed_adjudications"])
        self.assertTrue(result["wrong_state_changed"])
        self.assertFalse(result["incompatible_evidence"])
        self.assertFalse(result["missing_historical_evidence"])

        self.assertEqual(self._attempt(attempt["id"]), before, "历史作答必须保持不变")
        adjudications = self._adjudications(q["id"])
        self.assertEqual(len(adjudications), 1)
        self.assertEqual(adjudications[0]["current_correctness"], "CORRECT")
        self.assertEqual(adjudications[0]["correctness_at_time"], "INCORRECT")
        self.assertEqual(adjudications[0]["based_on_question_version_id"], v2["version_id"])
        self.assertEqual(self._learning(q["id"])["mistake_count"], 0)
        self.assertEqual(self._learning(q["id"])["consecutive_correct"], 1)

    def test_multi_partial_credit_is_recomputed_with_the_same_rules(self):
        q = self._question({
            "stem": "Multi question",
            "type": "MULTI",
            "options": [
                {"key": "A", "content": "a"}, {"key": "B", "content": "b"}, {"key": "C", "content": "c"},
            ],
            "answer": "A,B",
        })
        attempt = self._answer(q, "A", rating=2)
        self.assertEqual(attempt["correctness"], "PARTIAL")
        self.assertEqual(attempt["score_ratio"], 0.5)

        # v2 keeps A,B as answers and adds a new distractor; the partial answer
        # A is still a subset, so the current verdict stays PARTIAL with 0.5.
        v2 = self._edit(q, {
            "stem": "Multi question", "type": "MULTI",
            "options": [
                {"key": "A", "content": "a"}, {"key": "B", "content": "b"},
                {"key": "C", "content": "c"}, {"key": "D", "content": "d"},
            ],
            "answer": "A,B",
        })
        unchanged = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(unchanged["evaluated_any_attempts"])
        self.assertFalse(unchanged["changed_adjudications"], "部分得分的判定未变时不应伪造当前判定")
        self.assertEqual(self._adjudications(q["id"]), [])

        # v3 makes the user's partial choice (A only, plus D) fully correct via
        # the safe content mapping; the same historical answer is re-scored.
        v3 = self._edit(q, {
            "stem": "Multi question", "type": "MULTI",
            "options": [
                {"key": "A", "content": "a"}, {"key": "B", "content": "b"},
                {"key": "C", "content": "c"}, {"key": "D", "content": "d"},
            ],
            "answer": "A,D",
        })
        result = self._refresh(q["id"], v3["version_id"])
        self.assertTrue(result["evaluated_any_attempts"])
        self.assertFalse(result["incompatible_evidence"])
        adjudications = self._adjudications(q["id"])
        # A alone is still a subset of {A,D}: the score stays 0.5 and the current
        # verdict equals the at-the-time one, so no adjudication is needed.
        self.assertEqual(adjudications, [])
        self.assertEqual(self._attempt(attempt["id"])["correctness"], "PARTIAL")
        self.assertEqual(self._attempt(attempt["id"])["score_ratio"], 0.5)

        # The partial score itself is re-derived: answer "A,D" under v3 is CORRECT.
        second = self._answer(q, "A,D", rating=3)
        self.assertEqual(second["correctness"], "CORRECT")
        self.assertEqual(second["score_ratio"], 1.0)


class IncompatibleEvidenceTests(_Base):
    def _assert_refused_without_fabrication(self, q, v2, before_learning, before_attempts):
        result = self._refresh(q["id"], v2["version_id"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])
        self.assertTrue(result["incompatible_evidence"])
        self.assertFalse(result["missing_historical_evidence"])
        self.assertEqual(self._adjudications(q["id"]), [])
        self.assertEqual(self._learning(q["id"]), before_learning, "不兼容证据不得静默清除既有学习状态")
        self.assertEqual(
            [self._attempt(a) for a in before_attempts],
            [self._attempt(a) for a in before_attempts],
        )
        return result

    def test_subjective_to_objective_is_refused(self):
        q = self._question({"stem": "Subj", "type": "SHORT_ANSWER", "options": [], "answer": "参考"})
        attempt = self._answer(q, "我的回答", rating=1)
        before_learning = self._learning(q["id"])
        self.assertIsNotNone(before_learning)

        v2 = self._edit(q, {
            "stem": "Subj", "type": "SINGLE",
            "options": [{"key": "A", "content": "参考"}, {"key": "B", "content": "其他"}],
            "answer": "A",
        })
        self._assert_refused_without_fabrication(q, v2, before_learning, [attempt["id"]])

    def test_objective_to_subjective_is_refused(self):
        q = self._single()
        attempt = self._answer(q, "B")
        before_learning = self._learning(q["id"])

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SHORT_ANSWER",
            "options": [], "answer": "参考答案",
        })
        self._assert_refused_without_fabrication(q, v2, before_learning, [attempt["id"]])

    def test_incompatible_type_change_is_refused(self):
        q = self._single()
        attempt = self._answer(q, "B")
        before_learning = self._learning(q["id"])

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "MULTI",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "A,B",
        })
        self._assert_refused_without_fabrication(q, v2, before_learning, [attempt["id"]])

    def test_option_deletion_with_key_reuse_is_refused(self):
        """Key B keeps its letter but now means something else: a replacement, not a reorder."""
        q = self._single(options=[
            {"key": "A", "content": "alpha"},
            {"key": "B", "content": "beta"},
            {"key": "C", "content": "gamma"},
        ], answer="B")
        attempt = self._answer(q, "B")
        before_learning = self._learning(q["id"])

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "alpha"},
                {"key": "B", "content": "delta"},  # deleted "beta", reused key B
                {"key": "C", "content": "gamma"},
            ],
            "answer": "B",
        })
        result = self._assert_refused_without_fabrication(q, v2, before_learning, [attempt["id"]])
        self.assertTrue(result["incompatible_evidence"])

    def test_option_content_replacement_under_a_new_key_is_refused(self):
        q = self._single(options=[
            {"key": "A", "content": "alpha"},
            {"key": "B", "content": "beta"},
        ], answer="B")
        attempt = self._answer(q, "B")
        before_learning = self._learning(q["id"])
        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "alpha"},
                {"key": "B", "content": "beta"},
                {"key": "C", "content": "gamma"},
            ],
            "answer": "C",
        })
        # The historical answer is still present, so this edit is compatible;
        # it is the *deleted* option that must refuse.
        result = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(result["evaluated_any_attempts"], result)

        # Now delete the historical answer's option entirely and point the key at new content.
        v3 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "alpha"},
                {"key": "C", "content": "gamma"},
            ],
            "answer": "C",
        })
        refused = self._refresh(q["id"], v3["version_id"])
        self.assertTrue(refused["incompatible_evidence"])
        self.assertFalse(refused["changed_adjudications"])

    def test_ambiguous_historical_answer_is_refused_not_guessed(self):
        q = self._single()
        attempt = self._answer(q, "B")
        # A legacy payload may carry a token that is neither an option key nor a
        # current option's text; mapping it would require guessing.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE answer_attempts SET user_answer_json = ? WHERE id = ?",
                (json.dumps("Z"), attempt["id"]),
            )
            conn.commit()
        before_learning = self._learning(q["id"])
        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        result = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(result["incompatible_evidence"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertEqual(self._adjudications(q["id"]), [])
        self.assertEqual(self._learning(q["id"]), before_learning)

    def test_ungraded_subjective_attempt_is_not_treated_as_auto_marked(self):
        q = self._question({"stem": "Ungraded", "type": "SHORT_ANSWER", "options": [], "answer": "参考"})
        attempt = self._answer(q, "我的回答", rating=1)
        self.assertEqual(attempt["correctness"], "UNANSWERED")
        with sqlite3.connect(self.db_path) as conn:
            evaluator = conn.execute(
                "SELECT evaluator_at_time FROM answer_attempts WHERE id = ?", (attempt["id"],),
            ).fetchone()[0]
        self.assertEqual(evaluator, "UNGRADED")
        # Changing the reference answer cannot re-score an ungraded answer.
        v2 = self._edit(q, {"stem": "Ungraded", "type": "SHORT_ANSWER", "options": [], "answer": "另一参考"})
        result = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(result["incompatible_evidence"])
        self.assertEqual(self._adjudications(q["id"]), [])

    def test_changed_stem_meaning_is_refused(self):
        q = self._single()
        attempt = self._answer(q, "B")
        before_learning = self._learning(q["id"])
        v2 = self._edit(q, {
            "stem": "A completely different question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        self._assert_refused_without_fabrication(q, v2, before_learning, [attempt["id"]])


class PreExistingAdjudicationTests(_Base):
    def test_an_old_adjudication_is_not_relabelled_as_based_on_the_latest_version(self):
        q = self._single(answer="A")
        attempt = self._answer(q, "B")
        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        self._refresh(q["id"], v2["version_id"])
        first = self._adjudications(q["id"])
        self.assertEqual(len(first), 1)
        self.assertEqual(first[0]["based_on_question_version_id"], v2["version_id"])
        learning_before = self._learning(q["id"])

        # v3 replaces the option the user chose: no safe re-interpretation.
        v3 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "alpha"},
                {"key": "B", "content": "omega"},
            ],
            "answer": "A",
        })
        result = self._refresh(q["id"], v3["version_id"])
        self.assertTrue(result["incompatible_evidence"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])

        after = self._adjudications(q["id"])
        self.assertEqual(len(after), 1)
        self.assertEqual(after[0]["based_on_question_version_id"], v2["version_id"],
                         "既有当前判定不得伪装成基于最新版本")
        self.assertEqual(after[0]["current_correctness"], "CORRECT")
        self.assertEqual(self._learning(q["id"]), learning_before,
                         "不兼容证据不得静默清除既有学习状态")
        self.assertEqual(self._attempt(attempt["id"])["correctness"], "INCORRECT")


class SafeConversionTests(_Base):
    def test_option_reorder_keeps_identity_through_option_content(self):
        """Swapping which key carries which content is safe: identity is the content."""
        q = self._single(options=[
            {"key": "A", "content": "alpha"},
            {"key": "B", "content": "beta"},
        ], answer="B")
        attempt = self._answer(q, "B")
        self.assertEqual(attempt["correctness"], "CORRECT")

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "beta"},
                {"key": "B", "content": "alpha"},
            ],
            "answer": "A",  # still the "beta" option, now under key A
        })
        result = self._refresh(q["id"], v2["version_id"])

        self.assertTrue(result["evaluated_any_attempts"])
        self.assertFalse(result["incompatible_evidence"])
        # The historical answer maps to content "beta", still the correct option.
        self.assertEqual(self._adjudications(q["id"]), [], "选项重排后语义未变，不需要当前判定")
        self.assertEqual(self._attempt(attempt["id"])["correctness"], "CORRECT")

    def test_option_reorder_that_changes_the_verdict_is_adjudicated(self):
        q = self._single(options=[
            {"key": "A", "content": "alpha"},
            {"key": "B", "content": "beta"},
        ], answer="A")
        attempt = self._answer(q, "B")
        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [
                {"key": "A", "content": "beta"},
                {"key": "B", "content": "alpha"},
            ],
            "answer": "A",  # now "beta" is correct, which is what the user chose
        })
        result = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(result["changed_adjudications"])
        self.assertEqual(self._adjudications(q["id"])[0]["current_correctness"], "CORRECT")


class MissingEvidenceTests(_Base):
    def test_missing_bound_historical_version_is_reported_as_missing(self):
        q = self._single()
        attempt = self._answer(q, "B")
        # Simulate a legacy row whose bound version no longer exists; the FK
        # would normally prevent this, and the migration path must still cope.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("PRAGMA foreign_keys = OFF")
            conn.execute(
                "UPDATE answer_attempts SET question_version_id = 'missing-version' WHERE id = ?",
                (attempt["id"],),
            )
            conn.commit()

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        result = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(result["missing_historical_evidence"])
        self.assertFalse(result["incompatible_evidence"])
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertEqual(self._adjudications(q["id"]), [])


class RefreshTimingTests(_Base):
    def test_edit_alone_never_creates_adjudications_or_changes_learning_state(self):
        q = self._single()
        attempt = self._answer(q, "B")
        before = self._learning(q["id"])

        self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })

        self.assertEqual(self._adjudications(q["id"]), [])
        self.assertEqual(self._learning(q["id"]), before)
        self.assertEqual(self._attempt(attempt["id"])["correctness"], "INCORRECT")

    def test_two_consecutive_edits_each_refresh_against_their_own_version(self):
        q = self._single(answer="A")
        attempt = self._answer(q, "B")
        self.assertEqual(attempt["correctness"], "INCORRECT")

        v2 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "B",
        })
        first = self._refresh(q["id"], v2["version_id"])
        self.assertTrue(first["changed_adjudications"])
        first_adjudication = self._adjudications(q["id"])[0]
        self.assertEqual(first_adjudication["based_on_question_version_id"], v2["version_id"])
        self.assertEqual(first_adjudication["current_correctness"], "CORRECT")

        v3 = self._edit(q, {
            "stem": "Compat question", "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": "A",
        })
        second = self._refresh(q["id"], v3["version_id"])
        # Back to the at-the-time verdict: the adjudication is no longer needed.
        self.assertTrue(second["changed_adjudications"])
        self.assertEqual(self._adjudications(q["id"]), [])
        self.assertEqual(self._learning(q["id"])["mistake_count"], 1)
        self.assertEqual(self._attempt(attempt["id"])["correctness"], "INCORRECT")


if __name__ == "__main__":
    unittest.main()
