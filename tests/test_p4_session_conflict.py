"""CR-14 / I12: the server owns the same-mode session conflict gate.

These tests pin the parts of the contract that used to live only in the
frontend dialog:

- every creation entry (practice, mock exam, review queue) runs the same gate;
- the gate compares ``mode`` only, so Practice and Mock coexist and different
  learners never see each other's sessions;
- a finished or abandoned session does not block the next one;
- two concurrent starts of the same mode cannot both succeed, because the
  check happens inside the write transaction (``BEGIN IMMEDIATE``) rather than
  in a separate read;
- the refusal is a structured 409 carrying the blocking sessions, so the
  client can offer 继续 / 结束并新建 / 取消 without a second round-trip.
"""
import os
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.main import create_app


class SessionConflictTests(unittest.TestCase):
    def setUp(self):
        self._orig_secret = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        self.temp_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = str(Path(self.temp_dir.name) / "easyexam-conflict.db")
        self.app = create_app(self.db_path)
        self.client = TestClient(self.app)
        self.headers = self._login("conflict_owner")
        self.bank_id = self._bank(self.headers, "冲突题库")
        for index in range(3):
            self._question(self.headers, self.bank_id, f"冲突题 {index}")

    def tearDown(self):
        if self._orig_secret is not None:
            os.environ["EASYEXAM_SECRET_KEY"] = self._orig_secret
        else:
            os.environ.pop("EASYEXAM_SECRET_KEY", None)
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    # -- helpers ---------------------------------------------------------

    def _login(self, username):
        self.client.post("/api/v1/auth/register", json={"username": username, "password": "password-123456"})
        token = self.client.post(
            "/api/v1/auth/login",
            json={"username": username, "password": "password-123456"},
        ).json()["token"]
        return {"Authorization": f"Bearer {token}"}

    def _bank(self, headers, name):
        response = self.client.post("/api/v1/banks", headers=headers, json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]

    def _question(self, headers, bank_id, stem):
        response = self.client.post(f"/api/v1/banks/{bank_id}/questions", headers=headers, json={
            "stem": stem,
            "type": "SINGLE",
            "options": [{"key": "A", "content": "选项 A"}, {"key": "B", "content": "选项 B"}],
            "answer": "A",
        })
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _start_practice(self, headers, mode="PRACTICE", **extra):
        payload = {"bank_id": self.bank_id, "mode": mode}
        payload.update(extra)
        return self.client.post("/api/v1/practice/sessions", headers=headers, json=payload)

    def _start_exam(self, headers, **extra):
        payload = {"bank_id": self.bank_id}
        payload.update(extra)
        return self.client.post("/api/v1/exams/sessions", headers=headers, json=payload)

    def _active(self, headers):
        response = self.client.get("/api/v1/practice/sessions/active", headers=headers)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _active_rows_in_db(self, user_id=None):
        with sqlite3.connect(self.db_path) as conn:
            if user_id is None:
                return conn.execute(
                    "SELECT COUNT(*) FROM practice_sessions WHERE is_completed = 0"
                ).fetchone()[0]
            return conn.execute(
                "SELECT COUNT(*) FROM practice_sessions WHERE is_completed = 0 AND user_id = ?",
                (user_id,),
            ).fetchone()[0]

    # -- conflict semantics ----------------------------------------------

    def test_second_same_mode_start_is_refused_with_structured_conflict(self):
        first = self._start_practice(self.headers)
        self.assertEqual(first.status_code, 201, first.text)

        second = self._start_practice(self.headers)
        self.assertEqual(second.status_code, 409, second.text)
        detail = second.json()["detail"]
        self.assertEqual(detail["code"], "SESSION_ACTIVE_CONFLICT")
        self.assertEqual([row["id"] for row in detail["sessions"]], [first.json()["id"]])
        # The blocking row carries what the client needs to render the dialog.
        blocking = detail["sessions"][0]
        for key in ("bank_name", "mode", "total_questions", "answered_count"):
            self.assertIn(key, blocking)

        self.assertEqual(len(self._active(self.headers)), 1)

    def test_legacy_all_alias_conflicts_with_practice(self):
        """``ALL`` is the legacy spelling of an unscoped practice session."""
        self.assertEqual(self._start_practice(self.headers).status_code, 201)
        conflict = self._start_practice(self.headers, mode="ALL")
        self.assertEqual(conflict.status_code, 409, conflict.text)
        self.assertEqual(conflict.json()["detail"]["code"], "SESSION_ACTIVE_CONFLICT")

    def test_practice_and_mock_exam_coexist(self):
        practice = self._start_practice(self.headers)
        self.assertEqual(practice.status_code, 201, practice.text)
        exam = self._start_exam(self.headers)
        self.assertEqual(exam.status_code, 201, exam.text)

        modes = {row["mode"] for row in self._active(self.headers)}
        self.assertEqual(modes, {"PRACTICE", "EXAM"})

        # A running practice must not block the mock entry, and vice versa.
        second_exam = self._start_exam(self.headers)
        self.assertEqual(second_exam.status_code, 409, second_exam.text)
        self.assertEqual(second_exam.json()["detail"]["code"], "SESSION_ACTIVE_CONFLICT")

    def test_learners_do_not_block_each_other(self):
        other_headers = self._login("conflict_other")
        other_bank = self._bank(other_headers, "另一个题库")
        self._question(other_headers, other_bank, "另一个题")

        mine = self._start_practice(self.headers)
        self.assertEqual(mine.status_code, 201, mine.text)
        theirs = self.client.post(
            "/api/v1/practice/sessions",
            headers=other_headers,
            json={"bank_id": other_bank, "mode": "PRACTICE"},
        )
        self.assertEqual(theirs.status_code, 201, theirs.text)
        self.assertEqual(len(self._active(self.headers)), 1)
        self.assertEqual(len(self._active(other_headers)), 1)

    def test_completed_session_does_not_block(self):
        first = self._start_practice(self.headers)
        self.assertEqual(first.status_code, 201, first.text)
        completed = self.client.post(
            f"/api/v1/practice/sessions/{first.json()['id']}/complete", headers=self.headers,
        )
        self.assertEqual(completed.status_code, 200, completed.text)

        again = self._start_practice(self.headers)
        self.assertEqual(again.status_code, 201, again.text)

    def test_abandoned_session_does_not_block(self):
        first = self._start_practice(self.headers)
        self.assertEqual(first.status_code, 201, first.text)
        abandoned = self.client.post(
            f"/api/v1/practice/sessions/{first.json()['id']}/abandon", headers=self.headers,
        )
        self.assertEqual(abandoned.status_code, 200, abandoned.text)

        again = self._start_practice(self.headers)
        self.assertEqual(again.status_code, 201, again.text)

    def test_review_queue_conflicts_only_with_a_running_fsrs_session(self):
        question = self._question(self.headers, self.bank_id, "复习题")

        # A running PRACTICE is a different mode; the review queue may still run.
        self.assertEqual(self._start_practice(self.headers).status_code, 201)
        review = self.client.post(
            f"/api/v1/mistakes/{question['id']}/review",
            headers=self.headers,
            json={"user_answer": "A", "rating": 3},
        )
        self.assertEqual(review.status_code, 201, review.text)

        # A weak flag creates an immediately-due card, which is what an FSRS
        # session draws from. The reviewed question above is no longer due.
        due_question = self._question(self.headers, self.bank_id, "到期题")
        marked = self.client.post(f"/api/v1/learning/weak/{due_question['id']}", headers=self.headers)
        self.assertEqual(marked.status_code, 201, marked.text)
        fsrs = self._start_practice(self.headers, mode="FSRS", question_ids=[due_question["id"]])
        self.assertEqual(fsrs.status_code, 201, fsrs.text)
        blocked = self.client.post(
            f"/api/v1/mistakes/{question['id']}/review",
            headers=self.headers,
            json={"user_answer": "A", "rating": 3},
        )
        self.assertEqual(blocked.status_code, 409, blocked.text)
        self.assertEqual(blocked.json()["detail"]["code"], "SESSION_ACTIVE_CONFLICT")

    # -- error envelope ---------------------------------------------------

    def test_conflict_is_localised_when_the_client_asks_for_a_language(self):
        self.assertEqual(self._start_practice(self.headers).status_code, 201)
        conflict = self.client.post(
            "/api/v1/practice/sessions",
            headers={**self.headers, "Accept-Language": "zh-CN"},
            json={"bank_id": self.bank_id, "mode": "PRACTICE"},
        )
        self.assertEqual(conflict.status_code, 409, conflict.text)
        body = conflict.json()
        self.assertEqual(body["error_code"], "SESSION_ACTIVE_CONFLICT")
        self.assertIn("sessions", body["params"])
        self.assertEqual(len(body["params"]["sessions"]), 1)

    # -- concurrency ------------------------------------------------------

    def _race(self, calls):
        barrier = Barrier(len(calls))

        def run(call):
            barrier.wait()
            return call()

        with ThreadPoolExecutor(max_workers=len(calls)) as pool:
            return list(pool.map(run, calls))

    def test_concurrent_same_mode_starts_create_exactly_one_session(self):
        """A read-then-insert gate would let two requests both pass."""
        responses = self._race([lambda: self._start_practice(self.headers) for _ in range(4)])
        statuses = sorted(response.status_code for response in responses)
        self.assertEqual(statuses, [201, 409, 409, 409], [r.text for r in responses])
        for response in responses:
            if response.status_code == 409:
                self.assertEqual(response.json()["detail"]["code"], "SESSION_ACTIVE_CONFLICT")

        self.assertEqual(self._active_rows_in_db(), 1)
        self.assertEqual(len(self._active(self.headers)), 1)

    def test_concurrent_exam_starts_create_exactly_one_session(self):
        responses = self._race([lambda: self._start_exam(self.headers) for _ in range(4)])
        statuses = sorted(response.status_code for response in responses)
        self.assertEqual(statuses, [201, 409, 409, 409], [r.text for r in responses])
        self.assertEqual(self._active_rows_in_db(), 1)

    def test_concurrent_starts_across_modes_both_succeed(self):
        """Practice and Mock are different modes; the race must not block either."""
        calls = [
            lambda: self._start_practice(self.headers),
            lambda: self._start_exam(self.headers),
        ]
        responses = self._race(calls)
        self.assertEqual(sorted(r.status_code for r in responses), [201, 201], [r.text for r in responses])
        self.assertEqual({row["mode"] for row in self._active(self.headers)}, {"PRACTICE", "EXAM"})


if __name__ == "__main__":
    unittest.main()
