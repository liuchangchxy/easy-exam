"""Regression coverage for the P3 product-integration slices.

These pin the behaviour the interactive prototype relied on but the product did
not yet express: per-section exam points, partial credit, optional floor-zero,
exam history with a finish reason, selective card creation after a mock exam,
the broad FSRS due rule, server-calculated rating intervals, and the deduped
today queue.
"""

import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.main import create_app


class P3ProductSlicesTest(unittest.TestCase):
    def setUp(self):
        self._orig_secret = os.environ.get("EASYEXAM_SECRET_KEY")
        os.environ["EASYEXAM_SECRET_KEY"] = "easyexam-ci-secret-32bytes-passphrase!!"
        self.temp_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = str(Path(self.temp_dir.name) / "p3-slices.db")
        self.client = TestClient(create_app(self.db_path))
        self.client.post("/api/v1/auth/register", json={"username": "p3_user", "password": "password-123456"})
        token = self.client.post(
            "/api/v1/auth/login", json={"username": "p3_user", "password": "password-123456"}
        ).json()["token"]
        self.headers = {"Authorization": f"Bearer {token}"}
        self.bank = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "P3 题库"}).json()

    def tearDown(self):
        if self._orig_secret is not None:
            os.environ["EASYEXAM_SECRET_KEY"] = self._orig_secret
        else:
            os.environ.pop("EASYEXAM_SECRET_KEY", None)
        try:
            self.temp_dir.cleanup()
        except Exception:
            pass

    def _question(self, *, stem="题目", qtype="SINGLE", answer="A", options=None, bank_id=None, **extra):
        payload = {
            "stem": stem,
            "type": qtype,
            "answer": answer,
            "options": options or [
                {"key": "A", "content": "选项 A"},
                {"key": "B", "content": "选项 B"},
                {"key": "C", "content": "选项 C"},
            ],
        }
        payload.update(extra)
        resp = self.client.post(
            f"/api/v1/banks/{bank_id or self.bank['id']}/questions", headers=self.headers, json=payload
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def _profile(self, blueprint):
        profile = self.client.post("/api/v1/exams/profiles", headers=self.headers, json={"name": "P3 试卷"}).json()
        saved = self.client.post(
            f"/api/v1/exams/profiles/{profile['id']}/blueprint",
            headers=self.headers,
            json={"blueprint": blueprint},
        )
        self.assertEqual(saved.status_code, 201, saved.text)
        return profile

    def _start_exam(self, profile, total=0, bank_id=None):
        resp = self.client.post(
            "/api/v1/exams/sessions",
            headers=self.headers,
            json={"bank_id": bank_id or self.bank["id"], "profile_id": profile["id"], "total_questions": total},
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def _answer(self, session_id, question_id, value):
        return self.client.post(
            f"/api/v1/practice/sessions/{session_id}/attempts",
            headers=self.headers,
            json={"question_id": question_id, "user_answer": value},
        )

    def test_section_points_and_partial_credit(self):
        single = self._question(stem="单选题", qtype="SINGLE", answer="A")
        multi = self._question(stem="多选题", qtype="MULTI", answer="A,B")
        profile = self._profile({
            "sections": [
                {"type": "SINGLE", "count": 1, "points": 3},
                {"type": "MULTI", "count": 1, "points": 2},
            ]
        })
        session = self._start_exam(profile, total=2)
        questions = self.client.get(
            f"/api/v1/practice/sessions/{session['id']}/questions", headers=self.headers
        ).json()
        points = {q["id"]: q.get("points") for q in questions}
        self.assertEqual(points[single["id"]], 3.0)
        self.assertEqual(points[multi["id"]], 2.0)

        self.assertEqual(self._answer(session["id"], single["id"], "A").status_code, 201)
        self.assertEqual(self._answer(session["id"], multi["id"], "A").status_code, 201)
        report = self.client.post(
            f"/api/v1/exams/sessions/{session['id']}/complete", headers=self.headers
        ).json()

        self.assertEqual(report["score"], 4.0, "3 points + 2 × 0.5 partial")
        self.assertEqual(report["objective_full_score"], 5.0)
        self.assertEqual(report["score_rate"], 80.0)
        self.assertEqual(report["answered_accuracy"], 50.0)
        self.assertEqual(report["answers"][multi["id"]]["score"], 1.0)
        self.assertEqual(report["answers"][multi["id"]]["points"], 2.0)

    def test_floor_zero_keeps_raw_score_for_explanation(self):
        wrong = self._question(stem="必错题", answer="A")
        profile = self._profile({"negative_mark": 1, "floor_zero": True, "sections": [{"type": "SINGLE", "count": 1, "points": 3}]})
        session = self._start_exam(profile, total=1)
        self._answer(session["id"], wrong["id"], "B")
        report = self.client.post(
            f"/api/v1/exams/sessions/{session['id']}/complete", headers=self.headers
        ).json()
        self.assertEqual(report["score"], 0.0)
        self.assertEqual(report["raw_score"], -1.0)

    def test_exam_history_records_finish_reason(self):
        question = self._question(stem="历史题", answer="A")
        profile = self._profile({"sections": [{"type": "SINGLE", "count": 1}]})
        session = self._start_exam(profile, total=1)
        self._answer(session["id"], question["id"], "A")
        report = self.client.post(
            f"/api/v1/exams/sessions/{session['id']}/complete",
            headers=self.headers,
            json={"finish_reason": "timeout"},
        ).json()
        self.assertEqual(report["finish_reason"], "timeout")

        history = self.client.get("/api/v1/exams/history?range=all", headers=self.headers).json()
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["session_id"], session["id"])
        self.assertEqual(history[0]["finish_reason"], "timeout")
        self.assertEqual(history[0]["score"], 1.0)
        self.assertEqual(history[0]["objective_full_score"], 1.0)

        manual = self.client.get("/api/v1/exams/history?via=manual", headers=self.headers).json()
        self.assertEqual(manual, [])
        timeouts = self.client.get("/api/v1/exams/history?via=timeout", headers=self.headers).json()
        self.assertEqual(len(timeouts), 1)

    def test_first_time_correct_exam_answer_creates_no_card(self):
        question = self._question(stem="全对题", answer="A")
        profile = self._profile({"sections": [{"type": "SINGLE", "count": 1}]})
        session = self._start_exam(profile, total=1)
        self._answer(session["id"], question["id"], "A")
        self.client.post(f"/api/v1/exams/sessions/{session['id']}/complete", headers=self.headers)
        with sqlite3.connect(self.db_path) as conn:
            cards = conn.execute("SELECT COUNT(*) FROM fsrs_cards").fetchone()[0]
        self.assertEqual(cards, 0, "a clean first-time correct exam answer must not open a card")

        # A wrong exam answer still opens a card.
        other_bank = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "错题题库"}).json()
        other = self._question(stem="错题", answer="A", bank_id=other_bank["id"])
        second = self._start_exam(profile, total=1, bank_id=other_bank["id"])
        self._answer(second["id"], other["id"], "B")
        self.client.post(f"/api/v1/exams/sessions/{second['id']}/complete", headers=self.headers)
        with sqlite3.connect(self.db_path) as conn:
            cards = conn.execute("SELECT COUNT(*) FROM fsrs_cards").fetchone()[0]
        self.assertEqual(cards, 1)

    def test_cleared_mistake_card_still_appears_when_due(self):
        question = self._question(stem="已清除错题", answer="A")
        session = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers, json={"bank_id": self.bank["id"]}
        ).json()
        self._answer(session["id"], question["id"], "B")
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("UPDATE mistake_records SET is_cleared = 1")
            conn.execute("UPDATE learning_records SET is_cleared = 1, mistake_count = 1, consecutive_correct = 2")
            conn.execute("UPDATE fsrs_cards SET due_at = '2020-01-01 00:00:00'")
            conn.commit()
        due = self.client.get("/api/v1/mistakes/due", headers=self.headers).json()
        self.assertEqual([row["question_id"] for row in due], [question["id"]])

    def test_attempt_response_carries_four_rating_intervals(self):
        question = self._question(stem="评级间隔", answer="A")
        session = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers, json={"bank_id": self.bank["id"]}
        ).json()
        body = self._answer(session["id"], question["id"], "B").json()
        self.assertFalse(body["has_card"], "a first answer has no card yet")
        preview = {item["rating"]: item["scheduled_days"] for item in body["fsrs_preview"]}
        self.assertEqual(set(preview), {1, 2, 3, 4})
        self.assertEqual(preview[1], 1, "Again is scheduled one day out, never ten minutes")
        self.assertGreaterEqual(preview[4], preview[3])

    def test_non_counting_exam_keeps_history_but_not_learning_stats(self):
        question = self._question(stem="不计入学习题", answer="A")
        profile = self._profile({"sections": [{"type": "SINGLE", "count": 1}]})
        session = self._start_exam(profile, total=1)
        self._answer(session["id"], question["id"], "A")
        report = self.client.post(
            f"/api/v1/exams/sessions/{session['id']}/complete",
            headers=self.headers,
            json={"finish_reason": "manual"},
        )
        self.assertEqual(report.status_code, 200, report.text)

        # The report and history stay, but this exam is marked not to count.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE practice_sessions SET config_json = ? WHERE id = ?",
                (json.dumps({"record_mistakes": False, "bank_ids": [self.bank["id"]]}), session["id"]),
            )
            conn.commit()
        history = self.client.get("/api/v1/exams/history?range=all", headers=self.headers).json()
        self.assertEqual(len(history), 1)
        summary = self.client.get("/api/v1/learning/summary", headers=self.headers).json()
        self.assertEqual(summary["attempts"], 0)
        today = self.client.get("/api/v1/learning/today?minutes=30&new_limit=2", headers=self.headers).json()
        self.assertEqual(today["new_done_today"], 0)

    def test_csv_export_reimport_keeps_chapter_and_tags(self):
        chapter = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/chapters",
            headers=self.headers,
            json={"name": "第一章"},
        ).json()
        self._question(stem="章节回导题", answer="A", chapter_id=chapter["id"], tags=["高频"])
        exported = self.client.get(
            f"/api/v1/banks/{self.bank['id']}/export?format=csv", headers=self.headers
        )
        self.assertEqual(exported.status_code, 200)
        self.assertIn("章节", exported.text.splitlines()[0])

        target = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "回导题库"}).json()
        imported = self.client.post(
            f"/api/v1/imports/banks/{target['id']}",
            headers=self.headers,
            json={"format": "csv", "content": exported.text, "duplicate_strategy": "new"},
        )
        self.assertEqual(imported.status_code, 201, imported.text)
        questions = self.client.get(
            f"/api/v1/banks/{target['id']}/questions", headers=self.headers
        ).json()
        self.assertEqual(len(questions), 1)
        item = questions[0]
        chapter_id = item.get("chapter_id")
        self.assertTrue(chapter_id, "chapter must survive export/reimport")
        chapters = self.client.get(
            f"/api/v1/banks/{target['id']}/chapters", headers=self.headers
        ).json()
        self.assertEqual([row["name"] for row in chapters if row["id"] == chapter_id], ["第一章"])
        self.assertEqual(item.get("tags"), ["高频"])

    def test_csv_export_reimport_keeps_hierarchical_chapters_apart(self):
        question_chapters = {}
        for parent_name in ("上册", "下册"):
            parent = self.client.post(
                f"/api/v1/banks/{self.bank['id']}/chapters",
                headers=self.headers,
                json={"name": parent_name},
            ).json()
            child = self.client.post(
                f"/api/v1/banks/{self.bank['id']}/chapters",
                headers=self.headers,
                json={"name": "同名子章", "parent_id": parent["id"]},
            ).json()
            question = self._question(stem=f"{parent_name}同名子章题", answer="A", chapter_id=child["id"])
            question_chapters[question["id"]] = child["id"]

        exported = self.client.get(
            f"/api/v1/banks/{self.bank['id']}/export?format=csv", headers=self.headers
        )
        self.assertIn("上册 / 同名子章", exported.text)
        self.assertIn("下册 / 同名子章", exported.text)

        target = self.client.post("/api/v1/banks", headers=self.headers, json={"name": "层级回导"}).json()
        imported = self.client.post(
            f"/api/v1/imports/banks/{target['id']}",
            headers=self.headers,
            json={"format": "csv", "content": exported.content.decode("utf-8-sig"), "duplicate_strategy": "new"},
        )
        self.assertEqual(imported.status_code, 201, imported.text)

        target_chapters = self.client.get(
            f"/api/v1/banks/{target['id']}/chapters", headers=self.headers
        ).json()
        by_id = {row["id"]: row for row in target_chapters}
        paths = {}
        for row in target_chapters:
            current, parts = row, []
            while current:
                parts.append(current["name"])
                current = by_id.get(current.get("parent_id"))
            paths[row["id"]] = " / ".join(reversed(parts))
        self.assertEqual(
            sorted(path for path in paths.values() if " / " in path),
            ["上册 / 同名子章", "下册 / 同名子章"],
        )

        questions = self.client.get(
            f"/api/v1/banks/{target['id']}/questions", headers=self.headers
        ).json()
        self.assertEqual(len(questions), 2)
        imported_chapter_ids = {item["chapter_id"] for item in questions}
        self.assertEqual(len(imported_chapter_ids), 2, "同名子章节不得被错误合并")

    def test_seven_and_eight_option_questions_survive_export_roundtrip(self):
        seven = [{"key": key, "content": f"七项{key}"} for key in "ABCDEFG"]
        eight = [{"key": key, "content": f"八项{key}"} for key in "ABCDEFGH"]
        self._question(stem="七选项题", qtype="SINGLE", answer="G", options=seven)
        self._question(stem="八选项题", qtype="MULTI", answer="A,H", options=eight)

        for fmt in ("csv", "json", "xlsx"):
            exported = self.client.get(
                f"/api/v1/banks/{self.bank['id']}/export?format={fmt}", headers=self.headers
            )
            self.assertEqual(exported.status_code, 200, fmt)
            target = self.client.post(
                "/api/v1/banks", headers=self.headers, json={"name": f"选项回导-{fmt}"}
            ).json()
            if fmt == "xlsx":
                imported = self.client.post(
                    f"/api/v1/imports/banks/{target['id']}/file",
                    headers=self.headers,
                    files={
                        "file": (
                            "roundtrip.xlsx",
                            exported.content,
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        )
                    },
                    data={"duplicate_strategy": "new"},
                )
            elif fmt == "csv":
                imported = self.client.post(
                    f"/api/v1/imports/banks/{target['id']}",
                    headers=self.headers,
                    json={"format": "csv", "content": exported.content.decode("utf-8-sig"), "duplicate_strategy": "new"},
                )
            else:
                imported = self.client.post(
                    f"/api/v1/imports/banks/{target['id']}",
                    headers=self.headers,
                    json={"format": "json", "content": exported.text, "duplicate_strategy": "new"},
                )
            self.assertEqual(imported.status_code, 201, f"{fmt}: {imported.text}")
            questions = {
                item["stem"]: item
                for item in self.client.get(
                    f"/api/v1/banks/{target['id']}/questions", headers=self.headers
                ).json()
            }
            self.assertEqual(len(questions["七选项题"]["options"]), 7, f"{fmt} lost options")
            self.assertEqual(questions["七选项题"]["answer"], "G", fmt)
            self.assertEqual(len(questions["八选项题"]["options"]), 8, f"{fmt} lost options")
            self.assertEqual(questions["八选项题"]["answer"], "A,H", fmt)
            self.assertEqual([opt["content"] for opt in questions["八选项题"]["options"]], [f"八项{k}" for k in "ABCDEFGH"])

    def test_paper_full_score_is_distinct_from_objective_full_score(self):
        objective = self._question(stem="客观题", qtype="SINGLE", answer="A")
        subjective = self.client.post(
            f"/api/v1/banks/{self.bank['id']}/questions",
            headers=self.headers,
            json={"stem": "主观题", "type": "ESSAY", "answer": "", "options": []},
        )
        self.assertEqual(subjective.status_code, 201, subjective.text)
        subjective = subjective.json()
        profile = self._profile({
            "sections": [
                {"type": "SINGLE", "count": 1, "points": 3},
                {"type": "ESSAY", "count": 1, "points": 10},
            ]
        })
        session = self._start_exam(profile, total=2)
        self.assertEqual(self._answer(session["id"], objective["id"], "A").status_code, 201)
        self.assertEqual(self._answer(session["id"], subjective["id"], "论述内容").status_code, 201)
        report = self.client.post(
            f"/api/v1/exams/sessions/{session['id']}/complete", headers=self.headers
        ).json()

        self.assertEqual(report["objective_full_score"], 3.0)
        self.assertEqual(report["paper_full_score"], 13.0, "试卷总分必须包含未自动判分的主观题")
        self.assertEqual(report["ungraded_subjective_count"], 1)
        self.assertEqual(report["score"], 3.0)
        self.assertEqual(report["score_rate"], 100.0, "得分率以客观满分为分母")

        history = self.client.get("/api/v1/exams/history?range=all", headers=self.headers).json()
        self.assertEqual(history[0]["paper_full_score"], 13.0)
        self.assertEqual(history[0]["objective_full_score"], 3.0)

    def test_cross_day_session_does_not_recount_whole_timer_today(self):
        question = self._question(stem="跨天题", answer="A")
        session = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers, json={"bank_id": self.bank["id"]}
        ).json()
        self.assertEqual(self._answer(session["id"], question["id"], "A").status_code, 201)
        # The session was opened yesterday and only resumed today: its whole
        # accumulated timer must not be charged to today's budget.
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE practice_sessions SET created_at = datetime('now', '-1 day'),"
                " updated_at = CURRENT_TIMESTAMP, time_spent = 3600 WHERE id = ?",
                (session["id"],),
            )

        today = self.client.get("/api/v1/learning/today?minutes=30&new_limit=20", headers=self.headers).json()
        self.assertLessEqual(
            today["studied_minutes_today"], 5,
            "跨天会话不得把整场累计时长重复计入今天",
        )
        self.assertGreaterEqual(today["budget_remaining_minutes"], 25)

    def test_non_counting_exam_does_not_consume_daily_study_time(self):
        question = self._question(stem="不计入模考题", answer="A")
        profile = self._profile({"sections": [{"type": "SINGLE", "count": 1, "points": 1}]})
        started = self.client.post(
            "/api/v1/exams/sessions",
            headers=self.headers,
            json={
                "bank_id": self.bank["id"],
                "profile_id": profile["id"],
                "total_questions": 1,
                "time_limit": 10,
                "record_mistakes": False,
            },
        )
        self.assertEqual(started.status_code, 201, started.text)
        session = started.json()
        self.assertEqual(self._answer(session["id"], question["id"], "A").status_code, 201)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute("UPDATE practice_sessions SET time_spent = 1800 WHERE id = ?", (session["id"],))
        self.client.post(f"/api/v1/exams/sessions/{session['id']}/complete", headers=self.headers)

        today = self.client.get("/api/v1/learning/today?minutes=30&new_limit=20", headers=self.headers).json()
        self.assertEqual(today["studied_minutes_today"], 0, "不计入学习的模考不得消耗每日学习预算")

    def test_hierarchical_chapter_import_resolves_full_path(self):
        imported = self.client.post(
            f"/api/v1/imports/banks/{self.bank['id']}",
            headers=self.headers,
            json={
                "format": "json",
                "duplicate_strategy": "new",
                "content": json.dumps(
                    [
                        {"stem": "路径题一", "type": "SINGLE", "answer": "A", "chapter_name": "数学 / 代数 / 方程",
                         "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}]},
                        {"stem": "路径题二", "type": "SINGLE", "answer": "B", "chapter_name": "数学 / 几何 / 方程",
                         "options": [{"key": "A", "content": "甲"}, {"key": "B", "content": "乙"}]},
                    ],
                    ensure_ascii=False,
                ),
            },
        )
        self.assertEqual(imported.status_code, 201, imported.text)
        questions = self.client.get(
            f"/api/v1/banks/{self.bank['id']}/content/questions", headers=self.headers
        ).json()
        by_stem = {item["stem"]: item for item in questions}
        self.assertNotEqual(
            by_stem["路径题一"]["chapter_id"],
            by_stem["路径题二"]["chapter_id"],
            "不同父章节下的同名子章节必须保持独立",
        )
        self.assertEqual(by_stem["路径题一"]["chapter_path"], "数学 / 代数 / 方程")
        self.assertEqual(by_stem["路径题二"]["chapter_path"], "数学 / 几何 / 方程")

    def test_daily_preferences_persist_and_feed_today(self):
        saved = self.client.put(
            "/api/v1/users/preferences",
            headers=self.headers,
            json={"daily_minutes": 45, "daily_new_limit": 7},
        )
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json(), {"daily_minutes": 45, "daily_new_limit": 7})
        self.assertEqual(
            self.client.get("/api/v1/users/preferences", headers=self.headers).json(),
            {"daily_minutes": 45, "daily_new_limit": 7},
        )
        today = self.client.get("/api/v1/learning/today", headers=self.headers).json()
        self.assertEqual(today["budget_minutes"], 45)
        self.assertEqual(today["new_limit"], 7)

    def test_today_queue_puts_due_before_not_due_weak(self):
        due_question = self._question(stem="到期题", answer="A")
        weak_question = self._question(stem="薄弱未到期", answer="A")
        session = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers, json={"bank_id": self.bank["id"]}
        ).json()
        self._answer(session["id"], due_question["id"], "B")
        self._answer(session["id"], weak_question["id"], "B")
        self.client.post(f"/api/v1/learning/weak/{weak_question['id']}", headers=self.headers)
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                "UPDATE fsrs_cards SET due_at = '2999-01-01 00:00:00' WHERE question_id = ?",
                (weak_question["id"],),
            )
            conn.execute(
                "UPDATE fsrs_cards SET due_at = '2020-01-01 00:00:00' WHERE question_id = ?",
                (due_question["id"],),
            )
        today = self.client.get("/api/v1/learning/today?minutes=60&new_limit=10", headers=self.headers).json()
        ids = [item["question_id"] for item in today["items"]]
        self.assertEqual(ids[0], due_question["id"], "due review must come before a not-yet-due weak item")
        self.assertGreaterEqual(today["counts"]["due"], 1)

    def test_blueprint_shortage_fails_instead_of_silently_refilling(self):
        self._question(stem="唯一单题", answer="A")
        profile = self._profile({"sections": [{"type": "SINGLE", "count": 5, "points": 2}]})
        response = self.client.post(
            "/api/v1/exams/sessions",
            headers=self.headers,
            json={"bank_id": self.bank["id"], "profile_id": profile["id"]},
        )
        self.assertEqual(response.status_code, 422, response.text)
        self.assertIn("蓝图题目配比不足", response.json()["detail"])

    def test_today_queue_dedupes_and_applies_new_limit(self):
        wrong = self._question(stem="错题", answer="A")
        self._question(stem="新题一", answer="A")
        self._question(stem="新题二", answer="A")
        practice = self.client.post(
            "/api/v1/practice/sessions", headers=self.headers, json={"bank_id": self.bank["id"]}
        ).json()
        self._answer(practice["id"], wrong["id"], "B")

        today = self.client.get(
            "/api/v1/learning/today?minutes=30&new_limit=2", headers=self.headers
        ).json()
        ids = [item["question_id"] for item in today["items"]]
        self.assertEqual(len(ids), len(set(ids)), "one question appears once")
        self.assertEqual(today["new_done_today"], 1)
        self.assertEqual(today["counts"]["new"], 1, "the daily limit is reduced by today's new attempt")
        self.assertIn(wrong["id"], ids)
        self.assertEqual(today["items"][0]["question_id"], wrong["id"])
        self.assertTrue(today["queue_total"] >= 2)


if __name__ == "__main__":
    unittest.main()
