"""PR 97 product-closure regressions: review, archive, workspace and notes.

These pin the server-side contracts the new P3 screens rely on: practice
candidate study-state flags, chapter diagnosis with drillable ids, question
search for note linking, explicit asset link/unlink, and guarded permanent
deletion of an empty bank.
"""

import os
import tempfile
import unittest

from fastapi.testclient import TestClient

from backend.app.main import create_app


class P3ReviewWorkspaceClosureTest(unittest.TestCase):
    def setUp(self):
        self._orig_secret = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        self._temp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.db_path = self._temp_db.name
        self._temp_db.close()
        self.client = TestClient(create_app(self.db_path))
        self.headers = self._register("closure_owner")
        self.bank = self.client.post(
            "/api/v1/banks", headers=self.headers, json={"name": "收口题库"}
        ).json()

    def tearDown(self):
        if self._orig_secret is not None:
            os.environ["EASYEXAM_SECRET_KEY"] = self._orig_secret
        else:
            os.environ.pop("EASYEXAM_SECRET_KEY", None)
        for suffix in ("", "-wal", "-shm"):
            path = self.db_path + suffix
            if os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass

    def _register(self, username):
        self.client.post(
            "/api/v1/auth/register",
            json={"username": username, "password": "password-123456"},
        )
        token = self.client.post(
            "/api/v1/auth/login",
            json={"username": username, "password": "password-123456"},
        ).json()["token"]
        return {"Authorization": f"Bearer {token}"}

    def _question(self, *, stem="题目", bank_id=None, chapter_id=None):
        payload = {
            "stem": stem,
            "type": "SINGLE",
            "answer": "A",
            "options": [
                {"key": "A", "content": "选项 A"},
                {"key": "B", "content": "选项 B"},
            ],
        }
        if chapter_id:
            payload["chapter_id"] = chapter_id
        resp = self.client.post(
            f"/api/v1/banks/{bank_id or self.bank['id']}/questions",
            headers=self.headers,
            json=payload,
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def _practice(self, question, answer="B"):
        session = self.client.post(
            "/api/v1/practice/sessions",
            headers=self.headers,
            json={"bank_id": self.bank["id"], "mode": "PRACTICE", "question_ids": [question["id"]]},
        )
        self.assertEqual(session.status_code, 201, session.text)
        attempt = self.client.post(
            f"/api/v1/practice/sessions/{session.json()['id']}/attempts",
            headers=self.headers,
            json={"question_id": question["id"], "user_answer": answer},
        )
        self.assertEqual(attempt.status_code, 201, attempt.text)
        return session.json()

    # ---------------------------------------------------------------- practice

    def test_practice_candidates_expose_personal_study_state(self):
        fresh = self._question(stem="新题")
        wrong = self._question(stem="错题")

        rows = self.client.get(f"/api/v1/banks/{self.bank['id']}/questions", headers=self.headers).json()
        by_id = {row["id"]: row for row in rows}
        self.assertTrue(by_id[fresh["id"]]["is_new"])
        self.assertEqual(by_id[fresh["id"]]["study_state"], "NEW")

        self._practice(wrong)
        rows = self.client.get(f"/api/v1/banks/{self.bank['id']}/questions", headers=self.headers).json()
        by_id = {row["id"]: row for row in rows}
        self.assertFalse(by_id[wrong["id"]]["is_new"])
        self.assertTrue(by_id[wrong["id"]]["is_mistake"])
        self.assertEqual(by_id[wrong["id"]]["study_state"], "MISTAKE")

        self.client.post(f"/api/v1/learning/weak/{wrong['id']}", headers=self.headers)
        rows = self.client.get(f"/api/v1/banks/{self.bank['id']}/questions", headers=self.headers).json()
        by_id = {row["id"]: row for row in rows}
        self.assertTrue(by_id[wrong["id"]]["is_weak"])
        self.assertEqual(by_id[wrong["id"]]["study_state"], "WEAK")

    def test_weak_practice_mode_starts_a_flagged_question_before_it_is_due(self):
        question = self._question(stem="未到期薄弱题")
        self.client.post(f"/api/v1/learning/weak/{question['id']}", headers=self.headers)

        session = self.client.post(
            "/api/v1/practice/sessions",
            headers=self.headers,
            json={"bank_id": self.bank["id"], "mode": "WEAK"},
        )
        self.assertEqual(session.status_code, 201, session.text)
        self.assertEqual(session.json()["total_questions"], 1)

        questions = self.client.get(
            f"/api/v1/practice/sessions/{session.json()['id']}/questions", headers=self.headers
        ).json()
        self.assertEqual([row["id"] for row in questions], [question["id"]])

    # --------------------------------------------------------------- diagnosis

    def test_learning_trends_chapters_carry_path_counts_and_drill_ids(self):
        parent = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters",
            headers=self.headers,
            json={"name": "数据结构"},
        ).json()
        child = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters",
            headers=self.headers,
            json={"name": "树", "parent_id": parent["id"]},
        ).json()
        question = self._question(stem="二叉树", chapter_id=child["id"])
        self._practice(question, answer="B")

        trends = self.client.get("/api/v1/learning/trends", headers=self.headers).json()
        chapter = next(row for row in trends["chapters"] if row["chapter_id"] == child["id"])
        self.assertEqual(chapter["name"], "树")
        self.assertEqual(chapter["path"], "数据结构 / 树")
        self.assertEqual(chapter["wrong"], 1)
        self.assertEqual(chapter["attempts"], 1)
        self.assertIn(question["id"], chapter["question_ids"])

        # A personally excluded question must not be offered as a chapter drill.
        self.client.post(f"/api/v1/kills/{question['id']}", headers=self.headers)
        trends = self.client.get("/api/v1/learning/trends", headers=self.headers).json()
        self.assertNotIn(
            question["id"],
            [qid for row in trends["chapters"] for qid in row.get("question_ids", [])],
        )

    # ------------------------------------------------------------------ search

    def test_question_search_only_returns_accessible_banks(self):
        mine = self._question(stem="光合作用的过程")
        other_headers = self._register("closure_other")
        other_bank = self.client.post(
            "/api/v1/banks", headers=other_headers, json={"name": "别人的题库"}
        ).json()
        resp = self.client.post(
            f"/api/v1/banks/{other_bank['id']}/questions",
            headers=other_headers,
            json={
                "stem": "光合作用的暗反应",
                "type": "SINGLE",
                "answer": "A",
                "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        other = resp.json()

        results = self.client.get(
            "/api/v1/questions/search", headers=self.headers, params={"q": "光合作用"}
        ).json()
        ids = [row["id"] for row in results]
        self.assertIn(mine["id"], ids)
        self.assertNotIn(other["id"], ids)
        self.assertEqual(results[0]["bank_name"], "收口题库")
        self.assertIn("tags", results[0])

    # ------------------------------------------------------------------ assets

    def test_asset_link_can_be_changed_and_removed(self):
        first = self._question(stem="第一题")
        second = self._question(stem="第二题")
        asset = self.client.post(
            "/api/v1/assets",
            headers=self.headers,
            json={"asset_type": "NOTE", "content": "关联笔记", "question_id": first["id"]},
        ).json()

        changed = self.client.put(
            f"/api/v1/assets/{asset['id']}",
            headers=self.headers,
            json={"question_id": second["id"]},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()["question_id"], second["id"])

        unlinked = self.client.put(
            f"/api/v1/assets/{asset['id']}",
            headers=self.headers,
            json={"question_id": None},
        )
        self.assertEqual(unlinked.status_code, 200, unlinked.text)
        self.assertIsNone(unlinked.json()["question_id"])

    def test_asset_link_rejects_a_question_the_user_cannot_read(self):
        other_headers = self._register("closure_asset_other")
        other_bank = self.client.post(
            "/api/v1/banks", headers=other_headers, json={"name": "不可见题库"}
        ).json()
        hidden = self.client.post(
            f"/api/v1/banks/{other_bank['id']}/questions",
            headers=other_headers,
            json={
                "stem": "不可见题目",
                "type": "SINGLE",
                "answer": "A",
                "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}],
            },
        ).json()
        asset = self.client.post(
            "/api/v1/assets",
            headers=self.headers,
            json={"asset_type": "NOTE", "content": "笔记"},
        ).json()

        resp = self.client.put(
            f"/api/v1/assets/{asset['id']}",
            headers=self.headers,
            json={"question_id": hidden["id"]},
        )
        self.assertEqual(resp.status_code, 422)

    # ------------------------------------------------------------------- purge

    def test_empty_bank_can_be_permanently_deleted(self):
        empty = self.client.post(
            "/api/v1/banks", headers=self.headers, json={"name": "空题库"}
        ).json()
        resp = self.client.delete(f"/api/v1/banks/{empty['id']}/permanent", headers=self.headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertTrue(resp.json()["permanent"])
        listed = self.client.get("/api/v1/banks", headers=self.headers, params={"deleted": True}).json()
        self.assertNotIn(empty["id"], [bank["id"] for bank in listed])

    def test_bank_with_archived_questions_or_history_cannot_be_purged(self):
        question = self._question(stem="有题目的题库")
        resp = self.client.delete(
            f"/api/v1/banks/{self.bank['id']}/permanent", headers=self.headers
        )
        self.assertEqual(resp.status_code, 422)

        # Move the only question away: the bank is now empty but still holds the
        # learner's session and attempt, so deleting it must be refused.
        target = self.client.post(
            "/api/v1/banks", headers=self.headers, json={"name": "接收题库"}
        ).json()
        self._practice(question, answer="A")
        moved = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/questions/batch",
            headers=self.headers,
            json={
                "question_ids": [question["id"]],
                "operation": "move",
                "target_bank_id": target["id"],
            },
        )
        self.assertEqual(moved.status_code, 200, moved.text)
        resp = self.client.delete(
            f"/api/v1/banks/{self.bank['id']}/permanent", headers=self.headers
        )
        self.assertEqual(resp.status_code, 422)
        self.assertIn("学习记录", resp.json()["detail"])


if __name__ == "__main__":
    unittest.main()
