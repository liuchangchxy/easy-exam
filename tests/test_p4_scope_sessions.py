"""Scope config, runner config and session history (P4 §17.3 / §17.4)."""

import unittest
import tempfile
import sqlite3
import contextlib
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.main import create_app


class ScopeSessionTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.app = create_app(db_path=str(Path(self._tmp.name) / "scope.sqlite3"))
        self.client = TestClient(self.app)
        self.client.post("/api/v1/auth/register", json={"username": "scope", "password": "password-123456"})
        token = self.client.post(
            "/api/v1/auth/login", json={"username": "scope", "password": "password-123456"}
        ).json()["token"]
        self.headers = {"Authorization": f"Bearer {token}"}
        self.bank = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "范围题库"}).json()
        self.other_bank = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "另一个题库"}).json()

    def tearDown(self):
        self._tmp.cleanup()

    # ---------------------------------------------------------------- helpers
    def add_question(self, bank_id, stem, qtype="SINGLE", difficulty=3, chapter_id=None, tags=None, headers=None):
        body = {
            "stem": stem,
            "type": qtype,
            "options": [] if qtype in ("ESSAY", "FILL") else [
                {"key": "A", "content": "甲"}, {"key": "B", "content": "乙"},
            ],
            "answer": "参考要点" if qtype in ("ESSAY", "FILL") else "A",
            "explanation": "解析",
            "difficulty": difficulty,
        }
        if qtype == "SINGLE":
            body["options"] = [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}]
            body["answer"] = "A"
        if chapter_id:
            body["chapter_id"] = chapter_id
        if tags:
            body["tags"] = tags
        resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions", headers=headers or self.headers, json=body,
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def headers_for(self, username):
        self.client.post(
            "/api/v1/auth/register", json={"username": username, "password": "password-123456"}
        )
        token = self.client.post(
            "/api/v1/auth/login", json={"username": username, "password": "password-123456"}
        ).json()["token"]
        return {"Authorization": f"Bearer {token}"}

    def start(self, body, headers=None):
        return self.client.post("/api/v1/practice/sessions", headers=headers or self.headers, json=body)

    def test_type_family_scope_filters_the_paper(self):
        self.add_question(self.bank["id"], "单选一", qtype="SINGLE")
        essay = self.add_question(self.bank["id"], "问答一", qtype="ESSAY")
        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"types": ["subjective"]},
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual([q["id"] for q in session["questions"]], [essay["id"]])
        # CR-14: close this paper before asking for the next one. Two papers in
        # the same mode are a conflict, not two ways to compare the filter.
        self.client.post(
            f"/api/v1/practice/sessions/{resp.json()['id']}/complete", headers=self.headers,
        )

        resp2 = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"types": ["SINGLE"]},
        })
        self.assertEqual(resp2.status_code, 201, resp2.text)
        session2 = self.client.get(
            f"/api/v1/practice/sessions/{resp2.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual([q["stem"] for q in session2["questions"]], ["单选一"])

    def test_chapter_scope_includes_descendants(self):
        parent = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters", headers=self.headers, json={"name": "一级"}
        )
        self.assertEqual(parent.status_code, 201, parent.text)
        parent_id = parent.json()["id"]
        child = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters",
            headers=self.headers,
            json={"name": "二级", "parent_id": parent_id},
        )
        self.assertEqual(child.status_code, 201, child.text)
        child_id = child.json()["id"]
        self.add_question(self.bank["id"], "子章节题", chapter_id=child_id)
        self.add_question(self.bank["id"], "无章节题")

        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"chapter_ids": [parent_id]},
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual([q["stem"] for q in session["questions"]], ["子章节题"])
        self.assertEqual(session["config"]["scope"]["chapter_ids"], [parent_id])

    def test_difficulty_and_tag_scope_intersect(self):
        self.add_question(self.bank["id"], "困难-标签", difficulty=5, tags=["重点"])
        self.add_question(self.bank["id"], "简单-标签", difficulty=1, tags=["重点"])
        self.add_question(self.bank["id"], "困难-无标签", difficulty=5)
        tags = self.client.get(
            f"/api/v1/banks/{self.bank['id']}/tags", headers=self.headers
        ).json()
        tag_id = next(t["id"] for t in tags if t["name"] == "重点")
        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"tag_ids": [tag_id], "difficulties": [5]},
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual([q["stem"] for q in session["questions"]], ["困难-标签"])

    def test_scope_with_no_match_is_refused_not_widened(self):
        self.add_question(self.bank["id"], "唯一题目", qtype="SINGLE", difficulty=1)
        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"difficulties": [5]},
        })
        self.assertEqual(resp.status_code, 422)
        self.assertIn("没有符合条件", resp.json()["detail"])
        self.assertEqual(self.client.get("/api/v1/practice/sessions/active", headers=self.headers).json(), [])

    def test_scope_can_span_banks(self):
        self.add_question(self.bank["id"], "甲库主观题", qtype="ESSAY")
        self.add_question(self.other_bank["id"], "乙库主观题", qtype="ESSAY")
        self.add_question(self.other_bank["id"], "乙库单选题")
        resp = self.start({
            "bank_id": self.bank["id"],
            "bank_ids": [self.other_bank["id"]],
            "mode": "PRACTICE",
            "config": {"types": ["subjective"]},
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual(sorted(q["stem"] for q in session["questions"]), ["乙库主观题", "甲库主观题"])

    def test_question_ids_stay_an_allow_list_inside_the_scope(self):
        keep = self.add_question(self.bank["id"], "范围内的题", qtype="SINGLE")
        extra = self.add_question(self.bank["id"], "范围外的题", qtype="SINGLE", difficulty=5)
        # The allow-list narrows inside the scope; it cannot add a question the
        # scope excluded, nor is it silently dropped.
        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "question_ids": [keep["id"], extra["id"]],
            "config": {"types": ["SINGLE"]},
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual([q["id"] for q in session["questions"]], [keep["id"], extra["id"]])

        # A scope that matches nothing under the named ids is refused, not widened.
        resp2 = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "question_ids": [keep["id"]],
            "config": {"types": ["subjective"]},
        })
        self.assertEqual(resp2.status_code, 422)
        self.assertIn("没有符合条件", resp2.json()["detail"])

    def test_get_session_exposes_runner_config(self):
        self.add_question(self.bank["id"], "计时题")
        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE", "time_limit": 15,
            "config": {"types": ["SINGLE"], "order": "RANDOM"},
        })
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual(session["config"]["order"], "RANDOM")
        self.assertEqual(session["config"]["types"], ["SINGLE"])
        self.assertEqual(session["time_limit"], 15)

    def test_scope_never_crosses_bank_membership(self):
        outsider = self.headers_for("scope_outsider")
        question = self.add_question(self.bank["id"], "私有范围题", tags=["重点"])

        denied = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"types": ["SINGLE"]},
        }, headers=outsider)
        self.assertEqual(denied.status_code, 404)
        self.assertEqual(
            self.client.get("/api/v1/practice/sessions/active", headers=outsider).json(), [],
            "被拒绝的范围请求不得留下会话",
        )

        own_bank = self.client.post(
            "/api/v1/banks", headers=outsider, json={"name": "外人题库"}
        ).json()
        self.add_question(own_bank["id"], "外人题", headers=outsider)
        mixed = self.start({
            "bank_id": own_bank["id"], "bank_ids": [self.bank["id"]], "mode": "PRACTICE",
            "config": {"types": ["SINGLE"]},
        }, headers=outsider)
        self.assertEqual(mixed.status_code, 404)
        self.assertEqual(
            self.client.get("/api/v1/practice/sessions/active", headers=outsider).json(), [],
            "多题库范围中任一题库无权访问时不得创建会话",
        )

        owned = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "question_ids": [question["id"]],
        })
        self.assertEqual(owned.status_code, 201, owned.text)
        read = self.client.get(
            f"/api/v1/practice/sessions/{owned.json()['id']}", headers=outsider
        )
        self.assertEqual(read.status_code, 404, "会话不得跨用户读取")

    def test_scoped_session_answer_reaches_the_learning_chain(self):
        question = self.add_question(self.bank["id"], "链路题", difficulty=3)
        started = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {"difficulties": [3]},
        })
        self.assertEqual(started.status_code, 201, started.text)
        attempt = self.client.post(
            f"/api/v1/practice/sessions/{started.json()['id']}/attempts",
            headers=self.headers,
            json={"question_id": question["id"], "user_answer": "B"},
        )
        self.assertEqual(attempt.status_code, 201, attempt.text)
        self.assertEqual(attempt.json()["correctness"], "INCORRECT")

        with contextlib.closing(sqlite3.connect(Path(self._tmp.name) / "scope.sqlite3")) as conn:
            evaluated = conn.execute(
                "SELECT evaluator_at_time, session_mode FROM answer_attempts WHERE id = ?",
                (attempt.json()["id"],),
            ).fetchone()
            self.assertEqual(evaluated, ("AUTO_RULE", "PRACTICE"))
            learning = conn.execute(
                "SELECT mistake_count, mastery_status FROM learning_records WHERE question_id = ?",
                (question["id"],),
            ).fetchone()
            self.assertEqual(learning, (1, "WEAK"))
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM mistake_records WHERE question_id = ?", (question["id"],)).fetchone()[0],
                1,
            )
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM fsrs_cards WHERE question_id = ?", (question["id"],)).fetchone()[0],
                1,
            )

    def test_all_scope_filters_apply_as_one_intersection(self):
        parent = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters", headers=self.headers, json={"name": "父章"}
        ).json()
        child = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters", headers=self.headers,
            json={"name": "子章", "parent_id": parent["id"]},
        ).json()
        match_child = self.add_question(
            self.bank["id"], "子章-重点-单选-难", difficulty=5, chapter_id=child["id"], tags=["重点"],
        )
        match_parent = self.add_question(
            self.bank["id"], "父章-重点-单选-难", difficulty=5, chapter_id=parent["id"], tags=["重点"],
        )
        self.add_question(
            self.bank["id"], "子章-重点-单选-易", difficulty=1, chapter_id=child["id"], tags=["重点"],
        )
        self.add_question(
            self.bank["id"], "子章-基础-单选-难", difficulty=5, chapter_id=child["id"], tags=["基础"],
        )
        self.add_question(
            self.bank["id"], "子章-重点-问答-难", qtype="ESSAY", difficulty=5,
            chapter_id=child["id"], tags=["重点"],
        )
        self.add_question(self.bank["id"], "无章节无标签")
        tag_id = next(
            t["id"] for t in self.client.get(
                f"/api/v1/banks/{self.bank['id']}/tags", headers=self.headers
            ).json() if t["name"] == "重点"
        )

        resp = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "config": {
                "preset": "custom", "scope": "custom", "order": "SEQUENTIAL",
                "chapter_ids": [parent["id"]], "tag_ids": [tag_id],
                "types": ["SINGLE"], "difficulties": [5],
            },
        })
        self.assertEqual(resp.status_code, 201, resp.text)
        session = self.client.get(
            f"/api/v1/practice/sessions/{resp.json()['id']}", headers=self.headers
        ).json()
        self.assertEqual(
            sorted(q["id"] for q in session["questions"]),
            sorted([match_child["id"], match_parent["id"]]),
        )
        self.assertEqual(session["config"]["scope"], {
            "chapter_ids": [parent["id"]], "tag_ids": [tag_id],
            "types": ["SINGLE"], "difficulties": [5],
        })

    def test_exam_entry_refuses_an_empty_scope_too(self):
        self.add_question(self.bank["id"], "只有简单题", difficulty=1)
        denied = self.client.post(
            "/api/v1/exams/sessions", headers=self.headers,
            json={"bank_id": self.bank["id"], "config": {"difficulties": [5]}},
        )
        self.assertEqual(denied.status_code, 422, denied.text)
        self.assertEqual(
            self.client.get("/api/v1/practice/sessions/active", headers=self.headers).json(), [],
            "模考入口的范围为空时也不得留下会话",
        )

    def test_session_pins_the_question_version_at_start(self):
        question = self.add_question(self.bank["id"], "原始题干")
        started = self.start({
            "bank_id": self.bank["id"], "mode": "PRACTICE",
            "question_ids": [question["id"]],
        })
        self.assertEqual(started.status_code, 201, started.text)
        session_id = started.json()["id"]

        edited = self.client.put(
            f"/api/v1/questions/{question['id']}", headers=self.headers,
            json={
                "stem": "修改后题干", "type": "SINGLE",
                "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}],
                "answer": "A", "difficulty": 3,
            },
        )
        self.assertEqual(edited.status_code, 200, edited.text)
        current = self.client.get(
            f"/api/v1/questions/{question['id']}", headers=self.headers
        ).json()
        self.assertEqual(current["stem"], "修改后题干")

        session = self.client.get(
            f"/api/v1/practice/sessions/{session_id}", headers=self.headers
        ).json()
        self.assertEqual(
            [q["stem"] for q in session["questions"]], ["原始题干"],
            "会话必须展示开始时冻结的版本，而不是编辑后的当前版本",
        )


class HistoryEndpointTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.app = create_app(db_path=str(Path(self._tmp.name) / "history.sqlite3"))
        self.client = TestClient(self.app)
        self.client.post("/api/v1/auth/register", json={"username": "history", "password": "password-123456"})
        token = self.client.post(
            "/api/v1/auth/login", json={"username": "history", "password": "password-123456"}
        ).json()["token"]
        self.headers = {"Authorization": f"Bearer {token}"}
        self.bank = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "历史题库"}).json()
        self.question = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/questions",
            headers=self.headers,
            json={
                "stem": "历史题", "type": "SINGLE",
                "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}],
                "answer": "A", "difficulty": 1,
            },
        ).json()

    def tearDown(self):
        self._tmp.cleanup()

    def _finish_practice(self, answer="A"):
        session = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers,
            json={"bank_id": self.bank["id"], "mode": "PRACTICE", "question_ids": [self.question["id"]]},
        ).json()
        self.client.post(
            f"/api/v1/practice/sessions/{session['id']}/attempts", headers=self.headers,
            json={"question_id": self.question["id"], "user_answer": answer},
        )
        report = self.client.post(
            f"/api/v1/practice/sessions/{session['id']}/complete", headers=self.headers
        ).json()
        return session, report

    def test_history_lists_finished_sessions_with_their_stored_report(self):
        session, report = self._finish_practice()
        history = self.client.get("/api/v1/practice/sessions/history", headers=self.headers).json()
        self.assertEqual(len(history), 1)
        entry = history[0]
        self.assertEqual(entry["id"], session["id"])
        self.assertEqual(entry["mode"], "PRACTICE")
        self.assertEqual(entry["bank_name"], "历史题库")
        self.assertEqual(entry["accuracy"], report["accuracy"])
        self.assertEqual(entry["correct_count"], 1)
        self.assertTrue(entry["has_report"])
        self.assertTrue(entry["completed_at"])

    def test_history_excludes_unfinished_and_abandoned_sessions(self):
        active = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers,
            json={"bank_id": self.bank["id"], "mode": "PRACTICE"},
        ).json()
        history = self.client.get("/api/v1/practice/sessions/history", headers=self.headers).json()
        self.assertEqual(history, [])
        self.client.post(f"/api/v1/practice/sessions/{active['id']}/abandon", headers=self.headers)
        history = self.client.get("/api/v1/practice/sessions/history", headers=self.headers).json()
        self.assertEqual(history, [])

    def test_history_keeps_the_report_even_after_question_edits(self):
        session, report = self._finish_practice()
        self.client.put(
            f"/api/v1/questions/{self.question['id']}", headers=self.headers,
            json={
                "stem": "历史题（改）", "type": "SINGLE",
                "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}],
                "answer": "B", "difficulty": 1,
            },
        )
        history = self.client.get("/api/v1/practice/sessions/history", headers=self.headers).json()
        self.assertEqual(history[0]["accuracy"], report["accuracy"])
        reopened = self.client.get(
            f"/api/v1/practice/sessions/{session['id']}", headers=self.headers
        ).json()
        self.assertEqual(reopened["report"]["accuracy"], report["accuracy"])


if __name__ == "__main__":
    unittest.main()
