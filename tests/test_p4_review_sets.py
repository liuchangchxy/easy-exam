"""Due / weak / mistakes are three different sets (BR-237, BR-238, CR-29).

The review views only work if the server keeps the three candidate sets apart:

- 到期 (due) is a card attribute — ``due_at <= now`` — and nothing else;
- 错题 (mistakes) is every uncleared mistake, whether or not its card is due;
- 薄弱 (weak) is every explicitly flagged question, whether or not it is due.

The 薄弱 view practises with an ordinary ``PRACTICE`` session over the weak set
(BR-238), so the candidate set can never be derived from the mode. These tests
build all three states in a real database, then assert the API reports three
distinct sets, that each preset starts exactly its own set, that an explicit
scope intersects the preset instead of replacing it, and that preview and
creation resolve the same paper.
"""

import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.main import create_app

FUTURE = "2099-01-01T00:00:00+00:00"


class ReviewSetTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = str(Path(self._tmp.name) / "review-sets.sqlite3")
        self.client = TestClient(create_app(self.db_path))
        self.headers, self.user_id = self._login("review_sets")
        self.bank_id = self._bank(self.headers, "复习集合题库")
        # Q1 mistake+due, Q2 weak-not-due, Q3 due only, Q4 mistake-not-due,
        # Q5 weak-not-due and subjective (for the scope intersection).
        self.q1 = self._question(self.bank_id, "错题且到期")
        self.q2 = self._question(self.bank_id, "薄弱但未到期")
        self.q3 = self._question(self.bank_id, "仅到期")
        self.q4 = self._question(self.bank_id, "错题但未到期")
        self.q5 = self._question(self.bank_id, "薄弱主观题", qtype="ESSAY")

        # A real wrong answer is how a mistake and its due card are produced.
        practice = self._start({
            "bank_id": self.bank_id,
            "mode": "PRACTICE",
            "question_ids": [self.q1["id"], self.q4["id"]],
        })
        self.assertEqual(practice.status_code, 201, practice.text)
        for question in (self.q1, self.q4):
            attempt = self.client.post(
                f"/api/v1/practice/sessions/{practice.json()['id']}/attempts",
                headers=self.headers,
                json={"question_id": question["id"], "user_answer": "B"},
            )
            self.assertEqual(attempt.status_code, 201, attempt.text)
        self.assertEqual(
            self.client.post(
                f"/api/v1/practice/sessions/{practice.json()['id']}/complete", headers=self.headers,
            ).status_code,
            200,
        )

        # The weak flag opens an immediately-due card, so Q2/Q5 start due and
        # are pushed into the future below: they must stay weak, not due.
        for question in (self.q2, self.q5):
            marked = self.client.post(f"/api/v1/learning/weak/{question['id']}", headers=self.headers)
            self.assertEqual(marked.status_code, 201, marked.text)

        # Q3 is due with neither a mistake nor a weak flag: a card that exists
        # because it was reviewed before, not because anything is wrong. Q1's
        # wrong answer scheduled it forward, so it is pinned due here too; Q2,
        # Q4 and Q5 are pushed into the future so "weak" and "mistake" must be
        # decided by something other than due-ness.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """INSERT INTO fsrs_cards(user_id, question_id, state, stability, difficulty, due_at)
                   VALUES (?, ?, 2, 15.0, 3.2, '2020-01-01 00:00:00')""",
                (self.user_id, self.q3["id"]),
            )
            conn.execute(
                "UPDATE fsrs_cards SET due_at = '2020-01-01 00:00:00' WHERE user_id = ? AND question_id = ?",
                (self.user_id, self.q1["id"]),
            )
            conn.execute(
                "UPDATE fsrs_cards SET due_at = ? WHERE user_id = ? AND question_id IN (?, ?, ?)",
                (FUTURE, self.user_id, self.q2["id"], self.q4["id"], self.q5["id"]),
            )

    def tearDown(self):
        self._tmp.cleanup()

    # ---------------------------------------------------------------- helpers

    def _login(self, username):
        self.client.post("/api/v1/auth/register", json={"username": username, "password": "password-123456"})
        body = self.client.post(
            "/api/v1/auth/login", json={"username": username, "password": "password-123456"}
        ).json()
        return {"Authorization": f"Bearer {body['token']}"}, body["user"]["id"]

    def _bank(self, headers, name):
        response = self.client.post("/api/v1/banks", headers=headers, json={"name": name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()["id"]

    def _question(self, bank_id, stem, qtype="SINGLE", headers=None):
        body = {"stem": stem, "type": qtype, "answer": "A"}
        if qtype == "SINGLE":
            body["options"] = [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}]
        response = self.client.post(
            f"/api/v1/banks/{bank_id}/questions", headers=headers or self.headers, json=body,
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def _start(self, payload):
        return self.client.post("/api/v1/practice/sessions", headers=self.headers, json=payload)

    def _preview(self, payload):
        return self.client.post("/api/v1/practice/sessions/preview", headers=self.headers, json=payload)

    def _session_questions(self, session_id):
        response = self.client.get(f"/api/v1/practice/sessions/{session_id}", headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _close(self, session_id):
        response = self.client.post(
            f"/api/v1/practice/sessions/{session_id}/complete", headers=self.headers,
        )
        self.assertEqual(response.status_code, 200, response.text)

    def _ids(self, rows):
        return sorted(row["question_id"] for row in rows)

    def _set_of(self, route):
        response = self.client.get(route, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        return self._ids(response.json())

    # --------------------------------------------------- three distinct sets

    def test_due_weak_and_mistakes_are_three_different_sets(self):
        due = self._set_of("/api/v1/mistakes/due")
        weak = self._set_of("/api/v1/mistakes/weak")
        mistakes = self._set_of("/api/v1/mistakes")

        # Due is the card attribute alone: Q1's wrong answer made it due, Q3
        # was reviewed before. Q4 is a mistake but not due, Q2/Q5 weak but not due.
        self.assertEqual(due, sorted([self.q1["id"], self.q3["id"]]))
        # Weak includes the flagged questions even though neither is due.
        self.assertEqual(weak, sorted([self.q2["id"], self.q5["id"]]))
        # Mistakes include the uncleared wrong answers even though Q4 is not due.
        self.assertEqual(mistakes, sorted([self.q1["id"], self.q4["id"]]))

        self.assertNotEqual(due, weak)
        self.assertNotEqual(due, mistakes)
        self.assertNotEqual(weak, mistakes)

    # ------------------------------------------------- presets pick their set

    def test_due_preset_draws_only_the_due_set(self):
        started = self._start({"bank_id": self.bank_id, "mode": "FSRS", "config": {"preset": "due"}})
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(sorted(q["id"] for q in session["questions"]), sorted([self.q1["id"], self.q3["id"]]))
        self.assertEqual(session["config"]["preset"], "due")
        self.assertEqual(session["config"]["bank_ids"], [self.bank_id])
        self.assertEqual(session["config"]["scope"], {})
        self._close(started.json()["id"])

    def test_mistakes_preset_draws_only_the_mistake_set(self):
        started = self._start({"bank_id": self.bank_id, "mode": "MISTAKE", "config": {"preset": "mistakes"}})
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(sorted(q["id"] for q in session["questions"]), sorted([self.q1["id"], self.q4["id"]]))
        self._close(started.json()["id"])

    def test_weak_preset_is_an_ordinary_practice_over_the_weak_set(self):
        """BR-238: the 薄弱 view starts PRACTICE, not FSRS, and includes not-due rows."""
        started = self._start({"bank_id": self.bank_id, "mode": "PRACTICE", "config": {"preset": "weak"}})
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(session["mode"], "PRACTICE")
        self.assertEqual(sorted(q["id"] for q in session["questions"]), sorted([self.q2["id"], self.q5["id"]]))
        self.assertEqual(session["config"]["preset"], "weak")
        self._close(started.json()["id"])

    def test_legacy_string_scope_is_still_a_weak_preset(self):
        """Older clients sent ``scope`` as a bare string; it names the same set."""
        started = self._start({"bank_id": self.bank_id, "mode": "PRACTICE", "config": {"scope": "weak"}})
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(sorted(q["id"] for q in session["questions"]), sorted([self.q2["id"], self.q5["id"]]))
        # The stored config is canonical even though the request was not.
        self.assertEqual(session["config"]["preset"], "weak")
        self.assertEqual(session["config"]["scope"], {})
        self._close(started.json()["id"])

    # ------------------------------------------- scope intersects the preset

    def test_explicit_scope_intersects_the_weak_set(self):
        started = self._start({
            "bank_id": self.bank_id,
            "mode": "PRACTICE",
            "config": {"preset": "weak", "types": ["subjective"]},
        })
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual([q["id"] for q in session["questions"]], [self.q5["id"]])
        self.assertEqual(session["config"]["scope"]["types"], ["SUBJECTIVE"])
        self._close(started.json()["id"])

    def test_scope_outside_the_preset_is_refused_not_widened(self):
        # Q3 is due but not weak: a subjective scope inside the weak set is empty.
        started = self._start({
            "bank_id": self.bank_id,
            "mode": "PRACTICE",
            "config": {"preset": "weak", "difficulties": [1]},
        })
        self.assertEqual(started.status_code, 422, started.text)
        self.assertIn("没有符合条件", started.json()["detail"])

    # ------------------------------------------------------ empty weak set

    def test_empty_weak_set_is_refused_with_400_and_never_widened(self):
        other_headers, _ = self._login("review_sets_fresh")
        bank = self._bank(other_headers, "空白题库")
        self._question(bank, "从未标记的题", qtype="SINGLE", headers=other_headers)

        started = self.client.post(
            "/api/v1/practice/sessions",
            headers=other_headers,
            json={"bank_id": bank, "mode": "PRACTICE", "config": {"preset": "weak"}},
        )
        self.assertEqual(started.status_code, 400, started.text)
        self.assertIn("没有符合条件", started.json()["detail"])
        self.assertEqual(
            self.client.get("/api/v1/practice/sessions/active", headers=other_headers).json(), [],
        )

        # Preview reports the empty set as a fact (0), never as a whole-bank count.
        preview = self.client.post(
            "/api/v1/practice/sessions/preview",
            headers=other_headers,
            json={"bank_id": bank, "mode": "PRACTICE", "config": {"preset": "weak"}},
        )
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["count"], 0)

    # ------------------------------------------ preview == creation paper

    def test_preview_and_creation_resolve_the_same_paper(self):
        payload = {"bank_id": self.bank_id, "mode": "PRACTICE", "config": {"preset": "weak"}}
        preview = self._preview(payload)
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["family"], "weak")
        self.assertEqual(preview.json()["count"], 2)
        self.assertEqual(preview.json()["selected_count"], 2)

        started = self._start(payload)
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(len(session["questions"]), preview.json()["selected_count"])
        self.assertEqual(session["total_questions"], preview.json()["selected_count"])
        self._close(started.json()["id"])

    def test_truncation_is_shared_by_preview_and_creation(self):
        payload = {
            "bank_id": self.bank_id, "mode": "PRACTICE", "total_questions": 1,
            "config": {"preset": "weak"},
        }
        preview = self._preview(payload)
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["count"], 2)
        self.assertEqual(preview.json()["selected_count"], 1)

        started = self._start(payload)
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(len(session["questions"]), 1)
        self._close(started.json()["id"])

    # ------------------------------------- canonical config / history scope

    def test_recite_records_its_recording_policy_in_the_canonical_config(self):
        started = self._start({
            "bank_id": self.bank_id,
            "mode": "PRACTICE",
            "record_mistakes": False,
            "config": {"preset": "recite", "answer_mode": "RECITE", "feedback": "DEFERRED"},
        })
        self.assertEqual(started.status_code, 201, started.text)
        session = self._session_questions(started.json()["id"])
        self.assertEqual(session["config"]["record_mistakes"], False)
        self.assertEqual(session["config"]["preset"], "recite")
        self.assertEqual(session["config"]["bank_ids"], [self.bank_id])
        self._close(started.json()["id"])

    def test_legacy_string_scope_still_produces_a_readable_report_scope(self):
        """A session stored with ``scope: "all"`` must report "no filter", not blank."""
        started = self._start({"bank_id": self.bank_id, "mode": "PRACTICE"})
        self.assertEqual(started.status_code, 201, started.text)
        session_id = started.json()["id"]

        # Simulate a row written before the config was normalised.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE practice_sessions SET config_json = ? WHERE id = ?",
                (json.dumps({"preset": "all", "scope": "all"}, ensure_ascii=False), session_id),
            )

        self._close(session_id)
        session = self._session_questions(session_id)
        self.assertEqual(session["report"]["scope"], {
            "chapter_ids": [], "tag_ids": [], "types": [], "difficulties": [],
        })

    def test_historical_report_keeps_the_scope_it_was_completed_with(self):
        started = self._start({
            "bank_id": self.bank_id, "mode": "PRACTICE", "config": {"types": ["SINGLE"]},
        })
        self.assertEqual(started.status_code, 201, started.text)
        session_id = started.json()["id"]
        self._close(session_id)
        first = self._session_questions(session_id)["report"]["scope"]
        self.assertEqual(first["types"], ["SINGLE"])

        # Rewriting the session's stored config later must not rewrite history.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE practice_sessions SET config_json = ? WHERE id = ?",
                (json.dumps({"preset": "all", "scope": "all"}), session_id),
            )
        again = self._session_questions(session_id)["report"]["scope"]
        self.assertEqual(again, first)


if __name__ == "__main__":
    unittest.main()
