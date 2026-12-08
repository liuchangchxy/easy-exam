"""P4 mock-exam acceptance: the combination events from the review ruling.

Every test asserts the database facts a report is built from (session state,
final attempts, learning records) *and* the user-visible outcome (report
fields, history row, HTTP status), because a 200 alone proves nothing.

The shared mechanisms under test:

- F01: one learning settlement at submission; the exam's final effective
  answer is the only one that settles; abandonment settles nothing.
- F02: the paper is frozen at start; a preview that no longer matches is
  refused instead of silently substituted.
- F03 / transaction: manual submit, the deadline sweep, lazy collection on
  read and a lost-response retry all share one terminal entry.
- BR-310/311: disclosed fallback, untimed papers, grace and auto-collection.
"""

import json
import os
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

# `backend.app.main` creates the app at import time and would migrate the
# repository's own data directory. Point it at a scratch file first; each test
# builds its own database through `create_app(self.db_path)`.
os.environ.setdefault("DB_PATH", os.path.join(tempfile.mkdtemp(prefix="easyexam-import-"), "import.db"))

from fastapi.testclient import TestClient

from backend.app.main import create_app


class MockExamAcceptanceTests(unittest.TestCase):
    def setUp(self):
        self._orig_secret = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        self.temp_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = str(__import__("pathlib").Path(self.temp_dir.name) / "acceptance.db")
        self.app = create_app(self.db_path)
        self.client = TestClient(self.app)
        self.client.post("/api/v1/auth/register", json={"username": "acceptance", "password": "password-123456"})
        payload = self.client.post(
            "/api/v1/auth/login",
            json={"username": "acceptance", "password": "password-123456"},
        ).json()
        self.user_id = payload["user"]["id"]
        self.headers = {"Authorization": f"Bearer {payload['token']}"}
        self.service = self.app.state.services.practice

    def tearDown(self):
        if self._orig_secret is not None:
            os.environ["EASYEXAM_SECRET_KEY"] = self._orig_secret
        else:
            os.environ.pop("EASYEXAM_SECRET_KEY", None)
        self.temp_dir.cleanup()

    # ----------------------------------------------------------------- helpers

    def _bank(self, name="模考验收题库"):
        response = self.client.post("/api/v1/banks", headers=self.headers, json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _question(self, bank_id, stem, *, answer="A", qtype="SINGLE", tags=None, chapter_id=None):
        payload = {
            "stem": stem,
            "type": qtype,
            "answer": answer,
            "options": [{"key": "A", "content": "选项 A"}, {"key": "B", "content": "选项 B"}],
            "explanation": f"{stem} 的解析",
            "tags": tags or [],
        }
        if chapter_id:
            payload["chapter_id"] = chapter_id
        response = self.client.post(f"/api/v1/banks/{bank_id}/questions", headers=self.headers, json=payload)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _profile(self, name="验收蓝图"):
        response = self.client.post("/api/v1/exams/profiles", headers=self.headers, json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _save_blueprint(self, profile_id, blueprint):
        response = self.client.post(
            f"/api/v1/exams/profiles/{profile_id}/blueprint",
            headers=self.headers,
            json={"blueprint": blueprint},
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _start_exam(self, bank_id, total, **extra):
        body = {"bank_id": bank_id, "total_questions": total, "time_limit": 60, "grace_seconds": 60}
        body.update(extra)
        response = self.client.post("/api/v1/exams/sessions", headers=self.headers, json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _sync(self, session_id, answers, answer_times=None):
        body = {"answers": answers}
        if answer_times is not None:
            body["answer_times"] = answer_times
        return self.client.post(f"/api/v1/practice/sessions/{session_id}/sync", headers=self.headers, json=body)

    def _complete(self, session_id, **extra):
        return self.client.post(f"/api/v1/practice/sessions/{session_id}/complete", headers=self.headers, json=extra)

    def _set_deadline(self, session_id, *, seconds_ago, grace=60):
        deadline = (datetime.now(timezone.utc) - timedelta(seconds=seconds_ago)).isoformat()
        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute(
                "UPDATE practice_sessions SET deadline_at = ?, grace_seconds = ? WHERE id = ?",
                (deadline, grace, session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def _rows(self, sql, params=()):
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            return [dict(r) for r in conn.execute(sql, params).fetchall()]
        finally:
            conn.close()

    def _session_row(self, session_id):
        rows = self._rows("SELECT * FROM practice_sessions WHERE id = ?", (session_id,))
        self.assertEqual(len(rows), 1)
        return rows[0]

    def _question_ids(self, session):
        return list(session["question_ids"])

    def _correct(self, question_ids):
        return {qid: "A" for qid in question_ids}

    # ------------------------------------------------- 1. edits after start

    def test_editing_question_chapter_tag_and_blueprint_does_not_change_the_started_paper(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "原始题目一", answer="A")
        q2 = self._question(bank["id"], "原始题目二", answer="A")
        chapter = self.client.post(
            f"/api/v1/banks/{bank['id']}/chapters", headers=self.headers, json={"name": "新章节"},
        ).json()
        profile = self._profile()
        self._save_blueprint(profile["id"], {"sections": [{"name": "单选", "type": "SINGLE", "count": 2}]})

        session = self._start_exam(bank["id"], 2, profile_id=profile["id"])
        session_id = session["id"]
        original = {q["id"]: q for q in self.client.get(
            f"/api/v1/practice/sessions/{session_id}/questions", headers=self.headers,
        ).json()}
        original_version = original[q1["id"]]["version_id"]

        # While the exam runs, its content is edited: new version, new chapter,
        # new tag, and a new blueprint version.
        edited = self.client.put(
            f"/api/v1/questions/{q1['id']}",
            headers=self.headers,
            json={
                "stem": "被改写的题干",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "选项 A"}, {"key": "B", "content": "选项 B"}],
                "answer": "B",
                "explanation": "新解析",
                "difficulty": 4,
                "tags": ["新标签"],
                "chapter_id": chapter["id"],
            },
        )
        self.assertEqual(edited.status_code, 200, edited.text)
        self._save_blueprint(profile["id"], {"sections": [{"name": "单选", "type": "SINGLE", "count": 1}]})

        self.assertEqual(self._sync(session_id, self._correct([q1["id"], q2["id"]])).status_code, 200)
        response = self._complete(session_id)
        self.assertEqual(response.status_code, 200, response.text)
        report = response.json()

        # The paper is the frozen snapshot from start: the edited answer B is
        # not used and the frozen stem is what the report shows.
        self.assertEqual(report["answers"][q1["id"]]["correct_answer"], "A")
        self.assertEqual(report["answers"][q1["id"]]["correctness"], "CORRECT")
        self.assertEqual(report["question_snapshots"][q1["id"]]["stem"], "原始题目一")
        self.assertEqual(report["score"], 2)
        self.assertEqual(report["blueprint_version"], 1)

        attempts = self._rows("SELECT * FROM answer_attempts WHERE session_id = ? ORDER BY question_id", (session_id,))
        self.assertEqual(len(attempts), 2)
        q1_attempt = [row for row in attempts if row["question_id"] == q1["id"]][0]
        self.assertEqual(q1_attempt["question_version_id"], original_version)
        self.assertEqual(json.loads(q1_attempt["user_answer_json"]), "A")

    # ------------------------------------------------- 2. repeated edits

    def test_repeated_answer_edits_settle_only_the_final_answer(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "同一道题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]

        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)
        self.assertEqual(self._sync(session_id, {q1["id"]: "B"}).status_code, 200)
        report = self._complete(session_id).json()

        # The last effective answer decides the score and the settlement.
        self.assertEqual(report["answers"][q1["id"]]["user_answer"], "B")
        self.assertEqual(report["answers"][q1["id"]]["correctness"], "INCORRECT")
        self.assertEqual(report["score"], 0)
        attempts = self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,))
        self.assertEqual(len(attempts), 1)
        self.assertEqual(json.loads(attempts[0]["user_answer_json"]), "B")
        learning = self._rows(
            "SELECT * FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q1["id"]),
        )
        self.assertEqual(len(learning), 1)
        self.assertEqual(learning[0]["mistake_count"], 1)

    # ------------------------------------------------- 3. deadline -> grace -> collect

    def test_deadline_then_grace_then_server_collection_on_read(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "到点收卷题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)

        # Past the deadline and past the grace window: only the server answers
        # it already holds may be scored.
        self._set_deadline(session_id, seconds_ago=120, grace=60)

        fresh = self.client.get(f"/api/v1/practice/sessions/{session_id}", headers=self.headers)
        self.assertEqual(fresh.status_code, 200, fresh.text)
        body = fresh.json()
        self.assertTrue(body["is_completed"])
        report = body["report"]
        self.assertEqual(report["submitted_via"], "auto_deadline")
        self.assertTrue(report["auto_collected"])
        self.assertEqual(report["score"], 1)

        row = self._session_row(session_id)
        self.assertEqual(row["status"], "completed")
        self.assertIsNotNone(row["result_json"])
        self.assertIsNotNone(row["settled_at"])
        self.assertEqual(row["submitted_via"], "auto_deadline")
        learning = self._rows(
            "SELECT * FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q1["id"]),
        )
        self.assertEqual(len(learning), 1, "collection must settle learning exactly once")

    # ------------------------------------------------- 4. deadline vs sync race

    def test_grace_accepts_only_answers_produced_before_the_deadline(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "宽限期题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)

        # Inside the grace window: a new answer stamped after the deadline is
        # refused, while the unchanged re-sync is accepted.
        self._set_deadline(session_id, seconds_ago=10, grace=60)
        late = datetime.now(timezone.utc).isoformat()
        raced = self._sync(session_id, {q1["id"]: {"user_answer": "B", "answered_at": late}})
        self.assertEqual(raced.status_code, 200, raced.text)
        self.assertEqual(raced.json().get("rejected_late_answers"), 1)
        self.assertEqual(json.loads(self._session_row(session_id)["answers_json"])[q1["id"]], "A")

        report = self._complete(session_id).json()
        self.assertEqual(report["answers"][q1["id"]]["user_answer"], "A")
        self.assertEqual(report["score"], 1)

    # ------------------------------------------------- 5. manual submit vs sweep

    def test_manual_submit_and_sweep_share_one_outcome(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "并发收卷题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)

        first = self._complete(session_id)
        self.assertEqual(first.status_code, 200, first.text)
        first_report = first.json()

        # The sweep now considers the same row due: it must not collect it a
        # second time and must not create a second settlement.
        self._set_deadline(session_id, seconds_ago=120, grace=60)
        swept = self.service.sweep_expired_exams()
        self.assertEqual(swept["collected"], [])
        second = self._complete(session_id).json()
        self.assertEqual(second, first_report)
        self.assertEqual(len(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,))), 1)

    # ------------------------------------------------- 6. abandon vs submit

    def test_abandoned_exam_cannot_be_completed_and_settles_nothing(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "放弃题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)
        self.client.post(f"/api/v1/practice/sessions/{session_id}/abandon", headers=self.headers)

        response = self._complete(session_id)
        self.assertEqual(response.status_code, 409, response.text)
        row = self._session_row(session_id)
        self.assertEqual(row["status"], "abandoned")
        self.assertIsNone(row["result_json"])
        self.assertIsNone(row["settled_at"])
        self.assertEqual(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,)), [])
        self.assertEqual(self._rows("SELECT * FROM learning_records WHERE user_id = ?", (self.user_id,)), [])

    # ------------------------------------------------- 7. settlement failure rollback

    def test_settlement_failure_rolls_back_and_a_retry_succeeds(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "回滚题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)

        original = type(self.service.practices)._settle_exam_learning_on_conn

        def _boom(self_, *args, **kwargs):
            raise RuntimeError("injected settlement failure")

        type(self.service.practices)._settle_exam_learning_on_conn = _boom
        try:
            with self.assertRaises(RuntimeError):
                self.service.complete_session(self.user_id, session_id)
        finally:
            type(self.service.practices)._settle_exam_learning_on_conn = original

        # The whole terminal transaction rolled back: still active, no report,
        # no attempts and no learning writes.
        row = self._session_row(session_id)
        self.assertEqual(row["status"], "active")
        self.assertIsNone(row["result_json"])
        self.assertIsNone(row["settled_at"])
        self.assertEqual(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,)), [])
        self.assertEqual(self._rows("SELECT * FROM learning_records WHERE user_id = ?", (self.user_id,)), [])

        retried = self._complete(session_id)
        self.assertEqual(retried.status_code, 200, retried.text)
        self.assertEqual(retried.json()["score"], 1)
        self.assertEqual(len(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,))), 1)

    # ------------------------------------------------- 8. lost response retry

    def test_lost_response_retry_returns_the_same_persisted_report(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "重试题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)

        first = self._complete(session_id).json()
        row_before = self._session_row(session_id)
        second = self._complete(session_id).json()
        row_after = self._session_row(session_id)

        self.assertEqual(first, second)
        self.assertEqual(row_before["completed_at"], row_after["completed_at"])
        self.assertEqual(row_before["settled_at"], row_after["settled_at"])
        self.assertEqual(len(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,))), 1)

    # ------------------------------------------------- 9. practice + mock same question

    def test_practice_then_exam_on_the_same_question_settle_in_order(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "同一道题的练习与模考")

        practice = self.client.post(
            "/api/v1/practice/sessions",
            headers=self.headers,
            json={
                "bank_id": bank["id"],
                "mode": "PRACTICE",
                "total_questions": 1,
                "question_ids": [q1["id"]],
            },
        )
        self.assertEqual(practice.status_code, 201, practice.text)
        practice_id = practice.json()["id"]
        self.client.post(
            f"/api/v1/practice/sessions/{practice_id}/attempts",
            headers=self.headers,
            json={"question_id": q1["id"], "user_answer": "A"},
        )
        practice_learning = self._rows(
            "SELECT * FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q1["id"]),
        )[0]
        self.assertEqual(practice_learning["consecutive_correct"], 1)

        exam = self._start_exam(bank["id"], 1)
        exam_id = exam["id"]
        self.assertEqual(self._sync(exam_id, {q1["id"]: "B"}).status_code, 200)
        report = self._complete(exam_id).json()
        self.assertEqual(report["answers"][q1["id"]]["correctness"], "INCORRECT")

        after = self._rows(
            "SELECT * FROM learning_records WHERE user_id = ? AND question_id = ?",
            (self.user_id, q1["id"]),
        )[0]
        self.assertEqual(after["mistake_count"], 1)
        self.assertEqual(after["consecutive_correct"], 0)
        modes = {row["session_mode"] for row in self._rows(
            "SELECT session_mode FROM answer_attempts WHERE user_id = ? AND question_id = ?",
            (self.user_id, q1["id"]),
        )}
        self.assertEqual(modes, {"PRACTICE", "EXAM"})

    # ------------------------------------------------- 10. recording policy off

    def test_recording_policy_off_keeps_score_and_writes_no_learning(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "不记录题")
        session = self._start_exam(bank["id"], 1, record_mistakes=False)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "B"}).status_code, 200)
        report = self._complete(session_id).json()

        self.assertFalse(report["record_mistakes"])
        self.assertEqual(report["score"], 0)
        self.assertEqual(report["incorrect_count"], 1)
        self.assertEqual(self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,)).__len__(), 1)
        self.assertEqual(self._rows("SELECT * FROM learning_records WHERE user_id = ?", (self.user_id,)), [])
        self.assertEqual(self._rows("SELECT * FROM mistake_records WHERE user_id = ?", (self.user_id,)), [])

        # Replaying from history reads the stored report verbatim.
        history = self.client.get("/api/v1/practice/sessions/history?mode=EXAM", headers=self.headers).json()
        self.assertEqual(history[0]["score"], 0)
        self.assertEqual(history[0]["score_rate"], 0)

    # ------------------------------------------------- 11. legacy completed report

    def test_legacy_completed_report_is_replayed_verbatim_and_not_resettled(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "历史题")
        session = self._start_exam(bank["id"], 1)
        session_id = session["id"]
        self.assertEqual(self._sync(session_id, {q1["id"]: "A"}).status_code, 200)
        report = self._complete(session_id).json()

        # Simulate a pre-migration row: completed report exists, but the
        # settlement/submit provenance was never recorded.
        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute(
                "UPDATE practice_sessions SET submitted_via = NULL, settled_at = NULL WHERE id = ?",
                (session_id,),
            )
            conn.commit()
        finally:
            conn.close()
        learning_before = self._rows("SELECT * FROM learning_records WHERE user_id = ?", (self.user_id,))
        self.assertEqual(len(learning_before), 1)
        attempts_before = self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,))

        replayed = self._complete(session_id)
        self.assertEqual(replayed.status_code, 200, replayed.text)
        self.assertEqual(replayed.json(), report)
        row = self._session_row(session_id)
        self.assertIsNone(row["settled_at"], "a legacy unknown settlement must not be fabricated")
        self.assertIsNone(row["submitted_via"])
        # A legacy row whose settlement is unknown is never replayed: learning
        # state and attempts stay exactly as they were.
        self.assertEqual(
            self._rows("SELECT * FROM learning_records WHERE user_id = ?", (self.user_id,)),
            learning_before,
        )
        self.assertEqual(
            self._rows("SELECT * FROM answer_attempts WHERE session_id = ?", (session_id,)),
            attempts_before,
        )

    # ------------------------------------------------- 12. preview -> start change

    def test_changed_paper_between_preview_and_start_is_refused_with_fresh_preview(self):
        bank = self._bank()
        q1 = self._question(bank["id"], "预览题一")
        self._question(bank["id"], "预览题二")

        preview_response = self.client.post(
            "/api/v1/exams/sessions/preview",
            headers=self.headers,
            json={"bank_id": bank["id"], "total_questions": 2},
        )
        self.assertEqual(preview_response.status_code, 200, preview_response.text)
        preview = preview_response.json()
        self.assertEqual(preview["selected_count"], 2)

        # The bank changes between the preview and the start, so the confirmed
        # paper is no longer the one that would be created.
        edited = self.client.put(
            f"/api/v1/questions/{q1['id']}",
            headers=self.headers,
            json={
                "stem": "预览后改写的题干",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "选项 A"}, {"key": "B", "content": "选项 B"}],
                "answer": "B",
                "explanation": "新解析",
                "difficulty": 3,
                "tags": [],
            },
        )
        self.assertEqual(edited.status_code, 200, edited.text)

        response = self.client.post(
            "/api/v1/exams/sessions",
            headers=self.headers,
            json={
                "bank_id": bank["id"],
                "total_questions": 2,
                "time_limit": 60,
                "preview_fingerprint": preview["fingerprint"],
            },
        )
        self.assertEqual(response.status_code, 409, response.text)
        body = response.json()
        detail = body.get("detail") if isinstance(body.get("detail"), dict) else body
        self.assertEqual(detail.get("code"), "PAPER_CHANGED")
        fresh = detail.get("preview") or {}
        self.assertNotEqual(fresh.get("fingerprint"), preview["fingerprint"])
        self.assertEqual(
            self._rows("SELECT * FROM practice_sessions WHERE user_id = ? AND mode = 'EXAM'", (self.user_id,)),
            [],
            "a refused start must not create a session",
        )


if __name__ == "__main__":
    unittest.main()
