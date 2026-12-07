"""§4: a session that opted out of mistake recording never enters the learning domain.

The evidence decision is made before any adjudication:

- a ``record_mistakes=false`` mock exam keeps its Attempt and its Report, but
  produces no CurrentAdjudication and touches no LearningState, MistakeRecord,
  FSRS card or learning event;
- the policy is the one frozen when the session started — a later blueprint edit
  cannot retroactively enrol the exam;
- the reverse holds too: an exam that recorded at start still participates after
  the blueprint is turned off;
- an explicit session config outranks the blueprint snapshot;
- a missing session or an undeterminable policy fails closed (no participation),
  rather than assuming the learner opted in;
- ordinary practice always records; an exam without a profile records by
  default.
"""
import json
import sqlite3
import tempfile
import unittest

from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.application.practice_service import PracticeService
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.exam_repository import ExamRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository


class _Base(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = f"{self.temp_dir.name}/p4_policy.db"
        migrate(self.db_path)
        self.users = UserRepository(self.db_path)
        self.user_sessions = UserSessionRepository(self.db_path)
        self.banks = BankRepository(self.db_path)
        self.questions = QuestionRepository(self.db_path)
        self.practices = PracticeRepository(self.db_path)
        self.exams = ExamRepository(self.db_path)

        self.auth = AuthService(self.users, self.user_sessions)
        self.bank_service = BankService(self.banks, self.questions)
        self.practice_service = PracticeService(self.practices, self.questions, self.banks, self.exams)

        self.user_id = self.auth.register("policy_owner", "Password123")["id"]
        self.bank_id = self.bank_service.create_bank(self.user_id, {"name": "Policy Bank"})["id"]
        self.question = self.bank_service.create_question(self.user_id, self.bank_id, {
            "stem": "Policy question",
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

    def _profile_and_blueprint(self, record_mistakes):
        profile = self.exams.create_profile(self.user_id, "Policy profile")
        blueprint = self.exams.save_blueprint(self.user_id, profile["id"], {
            "record_mistakes": record_mistakes,
            "sections": [{"type": "SINGLE", "count": 1}],
        })
        return profile, blueprint

    def _exam(self, profile_id, blueprint_id, record_mistakes=None):
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="EXAM", total_questions=1,
            exam_profile_id=profile_id, blueprint_id=blueprint_id,
            question_ids=[self.question["id"]], record_mistakes=record_mistakes,
        )
        attempt = self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
        )
        report = self.practice_service.complete_session(self.user_id, session["id"])
        return session, attempt, report

    def _refresh(self, apply_fsrs=True):
        latest = self.questions.get_for_user(self.question["id"], self.user_id)["version_id"]
        return self.questions.refresh_learning_state(
            self.user_id, self.question["id"], apply_fsrs=apply_fsrs,
            expected_question_version_id=latest,
        )

    def _edit_answer(self, answer):
        return self.questions.create_next_version(self.user_id, self.question["id"], {
            "stem": "Policy question",
            "type": "SINGLE",
            "options": [{"key": "A", "content": "alpha"}, {"key": "B", "content": "beta"}],
            "answer": answer,
        })

    def _counts(self):
        with sqlite3.connect(self.db_path) as conn:
            return {
                "attempts": conn.execute("SELECT COUNT(*) FROM answer_attempts").fetchone()[0],
                "adjudications": conn.execute("SELECT COUNT(*) FROM current_adjudications").fetchone()[0],
                "learning": conn.execute("SELECT COUNT(*) FROM learning_records").fetchone()[0],
                "mistakes": conn.execute("SELECT COUNT(*) FROM mistake_records").fetchone()[0],
                "cards": conn.execute("SELECT COUNT(*) FROM fsrs_cards").fetchone()[0],
                "events": conn.execute(
                    "SELECT COUNT(*) FROM learning_events WHERE event_type = 'ANSWER_ATTEMPTED'"
                ).fetchone()[0],
            }

    def _report_rows(self):
        with sqlite3.connect(self.db_path) as conn:
            conn.row_factory = sqlite3.Row
            return [dict(row) for row in conn.execute(
                "SELECT id, is_completed, result_json FROM practice_sessions WHERE mode = 'EXAM'"
            )]


class ExamOptOutTests(_Base):
    def test_blueprint_recording_off_never_enters_learning_domain_even_after_it_is_flipped_on(self):
        profile, blueprint = self._profile_and_blueprint(record_mistakes=False)
        session, attempt, report = self._exam(profile["id"], blueprint["id"])

        # The report is the exam's own historical fact and must survive.
        self.assertTrue(report["is_completed"])
        self.assertEqual(report["answered_count"], 1)
        self.assertEqual(report["correct_count"], 0)
        self.assertEqual(self._counts()["attempts"], 1)
        self.assertEqual(self._counts()["adjudications"], 0)
        self.assertEqual(self._counts()["learning"], 0)
        self.assertEqual(self._counts()["mistakes"], 0)
        self.assertEqual(self._counts()["cards"], 0)

        # Flip the blueprint on *after* the exam started; the session pinned the
        # old, immutable blueprint row and must keep using it.
        flipped = self.exams.save_blueprint(self.user_id, profile["id"], {
            "record_mistakes": True,
            "sections": [{"type": "SINGLE", "count": 1}],
        })
        self.assertNotEqual(flipped["id"], blueprint["id"])
        self._edit_answer("B")
        result = self._refresh()

        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertFalse(result["wrong_state_changed"])
        self.assertEqual(result["fsrs_status"], "not_applicable")
        self.assertEqual(self._counts()["adjudications"], 0)
        self.assertEqual(self._counts()["learning"], 0)
        self.assertEqual(self._counts()["mistakes"], 0)
        self.assertEqual(self._counts()["cards"], 0)

        # The historical report is unchanged and still exists.
        reports = self._report_rows()
        self.assertEqual(len(reports), 1)
        self.assertEqual(reports[0]["result_json"], json.dumps(report, ensure_ascii=False))

    def test_blueprint_recording_on_still_participates_after_it_is_turned_off(self):
        profile, blueprint = self._profile_and_blueprint(record_mistakes=True)
        session, attempt, report = self._exam(profile["id"], blueprint["id"])
        self.assertEqual(report["correct_count"], 0)
        self.assertEqual(self._counts()["learning"], 1)
        self.assertEqual(self._counts()["mistakes"], 1)
        self.assertEqual(self._counts()["cards"], 1, "记录错题的模考结束时必须进入复习计划")

        self.exams.save_blueprint(self.user_id, profile["id"], {
            "record_mistakes": False,
            "sections": [{"type": "SINGLE", "count": 1}],
        })
        self._edit_answer("B")
        result = self._refresh()

        # The outcome already entered the learning domain, so the frozen policy
        # (record) still applies: the new answer re-interprets the attempt.
        self.assertTrue(result["evaluated_any_attempts"])
        self.assertTrue(result["changed_adjudications"])
        adjudications = self.questions.list_current_adjudications(self.user_id, self.question["id"])
        self.assertEqual(len(adjudications), 1)
        self.assertEqual(adjudications[0]["current_correctness"], "CORRECT")
        self.assertEqual(adjudications[0]["correctness_at_time"], "INCORRECT")
        # The historical report stays as submitted.
        self.assertEqual(self._report_rows()[0]["result_json"], json.dumps(report, ensure_ascii=False))

    def test_explicit_session_config_outranks_the_blueprint(self):
        profile, blueprint = self._profile_and_blueprint(record_mistakes=True)
        session, attempt, report = self._exam(
            profile["id"], blueprint["id"], record_mistakes=False,
        )
        self.assertEqual(self._counts()["learning"], 0)
        self.assertEqual(self._counts()["mistakes"], 0)

        self.exams.save_blueprint(self.user_id, profile["id"], {
            "record_mistakes": True,
            "sections": [{"type": "SINGLE", "count": 1}],
        })
        self._edit_answer("B")
        result = self._refresh()
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertEqual(self._counts()["adjudications"], 0)
        self.assertEqual(self._counts()["mistakes"], 0)

    def test_missing_session_or_undeterminable_policy_fails_closed(self):
        profile, blueprint = self._profile_and_blueprint(record_mistakes=False)
        session, attempt, report = self._exam(profile["id"], blueprint["id"])

        # Simulate a legacy row whose session is gone and whose mode snapshot is
        # absent: the policy cannot be determined, so it must not participate.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("PRAGMA foreign_keys = OFF")
            conn.execute(
                "UPDATE answer_attempts SET session_id = 'missing-session', session_mode = NULL"
            )
            conn.commit()

        self._edit_answer("B")
        result = self._refresh()
        self.assertFalse(result["evaluated_any_attempts"])
        self.assertFalse(result["changed_adjudications"])
        self.assertEqual(self._counts()["adjudications"], 0)
        self.assertEqual(self._counts()["learning"], 0)


class DefaultParticipationTests(_Base):
    def test_practice_always_records(self):
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="PRACTICE", question_ids=[self.question["id"]],
        )
        self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
        )
        self.assertEqual(self._counts()["learning"], 1)
        self.assertEqual(self._counts()["mistakes"], 1)

        self._edit_answer("B")
        result = self._refresh()
        self.assertTrue(result["evaluated_any_attempts"])
        self.assertTrue(result["changed_adjudications"])

    def test_exam_without_a_profile_records_by_default(self):
        session = self.practice_service.start_session(
            self.user_id, self.bank_id, mode="EXAM", total_questions=1,
            question_ids=[self.question["id"]],
        )
        self.practice_service.submit_attempt(
            self.user_id, session["id"], self.question["id"], "B",
        )
        report = self.practice_service.complete_session(self.user_id, session["id"])
        self.assertEqual(report["answered_count"], 1)
        self.assertEqual(self._counts()["learning"], 1, "未绑定蓝图的模考默认记录学习结果")

        self._edit_answer("B")
        result = self._refresh()
        self.assertTrue(result["evaluated_any_attempts"])


if __name__ == "__main__":
    unittest.main()
