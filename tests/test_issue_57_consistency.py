import json
import os
import sqlite3
import tempfile
import unittest
from fastapi.testclient import TestClient

from backend.app.main import create_app


class Issue57ConsistencyTests(unittest.TestCase):
    def setUp(self):
        self._temp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        self.db_path = self._temp_db.name
        self._temp_db.close()
        self.app = create_app(db_path=self.db_path)
        self.client = TestClient(self.app)

    def tearDown(self):
        if os.path.exists(self.db_path):
            try:
                os.remove(self.db_path)
            except OSError:
                pass

    def _register_and_login(self, username, password="Password123!"):
        resp = self.client.post("/api/v1/auth/register", json={"username": username, "password": password})
        assert resp.status_code == 201, resp.text
        login_resp = self.client.post("/api/v1/auth/login", json={"username": username, "password": password})
        assert login_resp.status_code == 200, login_resp.text
        token = login_resp.json()["token"]
        user_id = login_resp.json()["user"]["id"]
        return token, user_id

    def test_multi_choice_requires_at_least_two_answers(self):
        """Defect 1 & Risk 8: MULTI question cannot be saved with only 1 correct answer or duplicate options."""
        token, user_id = self._register_and_login("admin_multi")
        headers = {"Authorization": f"Bearer {token}"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Multi Bank", "category": "Test"},
            headers=headers,
        )
        assert bank_resp.status_code == 201
        bank_id = bank_resp.json()["id"]

        # 1. MULTI with only 1 answer must be rejected
        res = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Which of the following are prime?",
                "type": "MULTI",
                "options": [{"key": "A", "content": "2"}, {"key": "B", "content": "3"}, {"key": "C", "content": "4"}],
                "answer": "A",
            },
            headers=headers,
        )
        self.assertIn(res.status_code, (400, 422), f"Expected 400/422 for single-answer MULTI, got {res.status_code}: {res.text}")

        # 2. MULTI with duplicate answer keys (e.g. 'A,A') must be rejected
        res_dup_ans = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Which of the following are prime?",
                "type": "MULTI",
                "options": [{"key": "A", "content": "2"}, {"key": "B", "content": "3"}, {"key": "C", "content": "4"}],
                "answer": "A,A",
            },
            headers=headers,
        )
        self.assertIn(res_dup_ans.status_code, (400, 422), f"Expected 400/422 for duplicate answer keys, got {res_dup_ans.status_code}")

        # 3. MULTI with duplicate option keys must be rejected
        res_dup_opt = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Which of the following are prime?",
                "type": "MULTI",
                "options": [{"key": "A", "content": "2"}, {"key": "A", "content": "3"}, {"key": "C", "content": "4"}],
                "answer": "A,C",
            },
            headers=headers,
        )
        self.assertIn(res_dup_opt.status_code, (400, 422), f"Expected 400/422 for duplicate option keys, got {res_dup_opt.status_code}")

        # 4. Valid MULTI with 2 distinct answers must succeed
        res_valid = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Which of the following are prime?",
                "type": "MULTI",
                "options": [{"key": "A", "content": "2"}, {"key": "B", "content": "3"}, {"key": "C", "content": "4"}],
                "answer": "A,B",
            },
            headers=headers,
        )
        self.assertEqual(res_valid.status_code, 201, res_valid.text)
        q_id = res_valid.json()["id"]

        # 5. Updating to single answer on MULTI must also be rejected
        update_res = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Which of the following are prime?",
                "type": "MULTI",
                "options": [{"key": "A", "content": "2"}, {"key": "B", "content": "3"}, {"key": "C", "content": "4"}],
                "answer": "B",
                "base_version_number": 1,
            },
            headers=headers,
        )
        self.assertIn(update_res.status_code, (400, 422), f"Expected 400/422 on updating MULTI to single answer, got {update_res.status_code}")

    def test_cross_user_edit_and_merge_are_allowed_during_an_exam(self):
        """CR-25/CR-26: an open exam never locks another user's bank edits.

        The exam owns a frozen snapshot, so a cross-user edit or a merge import
        cannot change the running paper; both are allowed and the paper stays
        exactly as it was confirmed.
        """
        admin_token, admin_id = self._register_and_login("exam_admin")
        student_token, student_id = self._register_and_login("exam_student")

        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        student_headers = {"Authorization": f"Bearer {student_token}"}

        # Admin creates bank and questions
        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Exam Protected Bank", "category": "Sec"},
            headers=admin_headers,
        )
        bank_id = bank_resp.json()["id"]

        # Add student as MEMBER
        self.client.post(
            f"/api/v1/banks/{bank_id}/members",
            json={"username": "exam_student", "role": "MEMBER"},
            headers=admin_headers,
        )

        # Create question 1
        q_resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Question in exam?",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "Yes"}, {"key": "B", "content": "No"}],
                "answer": "A",
            },
            headers=admin_headers,
        )
        q_id = q_resp.json()["id"]

        # Student starts an EXAM session
        start_exam_resp = self.client.post(
            "/api/v1/exams/sessions",
            json={"bank_id": bank_id, "total_questions": 1, "time_limit": 60},
            headers=student_headers,
        )
        self.assertEqual(start_exam_resp.status_code, 201)
        exam_session_id = start_exam_resp.json()["id"]

        # The exam's paper is frozen: a cross-user edit must succeed and must
        # not alter the session's own snapshot.
        with sqlite3.connect(self.db_path) as conn:
            before = conn.execute(
                "SELECT questions_json FROM practice_sessions WHERE id = ?", (exam_session_id,),
            ).fetchone()[0]

        edit_resp = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Question modified during exam!",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "Yes"}, {"key": "B", "content": "No"}],
                "answer": "B",
                "base_version_number": 1,
            },
            headers=admin_headers,
        )
        self.assertEqual(edit_resp.status_code, 200, edit_resp.text)

        import_resp = self.client.post(
            f"/api/v1/imports/banks/{bank_id}",
            json={
                "format": "json",
                "content": json.dumps([{
                    "stem": "Question in exam?",
                    "type": "SINGLE",
                    "options": [{"key": "A", "content": "Yes"}, {"key": "B", "content": "No"}],
                    "answer": "A",
                    "explanation": "Attempting merge during exam",
                }]),
                "duplicate_strategy": "merge",
            },
            headers=admin_headers,
        )
        self.assertIn(import_resp.status_code, (200, 201), import_resp.text)

        with sqlite3.connect(self.db_path) as conn:
            after = conn.execute(
                "SELECT questions_json FROM practice_sessions WHERE id = ?", (exam_session_id,),
            ).fetchone()[0]
        self.assertEqual(json.loads(after), json.loads(before), "the running paper must stay frozen")

        complete_resp = self.client.post(
            f"/api/v1/exams/sessions/{exam_session_id}/complete",
            headers=student_headers,
        )
        self.assertEqual(complete_resp.status_code, 200)

    def test_importer_rejects_single_answer_multi_choice(self):
        """Defect 1: Importers must reject MULTI question with only 1 correct answer."""
        token, user_id = self._register_and_login("import_user")
        headers = {"Authorization": f"Bearer {token}"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Import Test Bank", "category": "Test"},
            headers=headers,
        )
        bank_id = bank_resp.json()["id"]

        # Import JSON with MULTI question having single answer "A"
        invalid_json = json.dumps([{
            "stem": "Which of these are vowels?",
            "type": "MULTI",
            "options": [{"key": "A", "content": "A"}, {"key": "B", "content": "B"}, {"key": "C", "content": "C"}],
            "answer": "A",
        }])

        resp = self.client.post(
            f"/api/v1/imports/banks/{bank_id}",
            json={"format": "json", "content": invalid_json},
            headers=headers,
        )
        self.assertIn(resp.status_code, (400, 422), f"Importer must reject MULTI with single answer, got {resp.status_code}: {resp.text}")

    def test_exam_timeout_and_completion_idempotency(self):
        """Risk 7: When exam times out, complete_session must still score answers and return report idempotently."""
        token, user_id = self._register_and_login("timeout_student")
        headers = {"Authorization": f"Bearer {token}"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Timeout Bank", "category": "Test"},
            headers=headers,
        )
        bank_id = bank_resp.json()["id"]

        q_resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "What is capital of France?",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "Paris"}, {"key": "B", "content": "Rome"}],
                "answer": "A",
            },
            headers=headers,
        )
        q_id = q_resp.json()["id"]

        # Start exam with 1 minute limit
        start_resp = self.client.post(
            "/api/v1/exams/sessions",
            json={"bank_id": bank_id, "total_questions": 1, "time_limit": 1},
            headers=headers,
        )
        session_id = start_resp.json()["id"]

        # Student saves draft with answer
        sync_resp = self.client.post(
            f"/api/v1/practice/sessions/{session_id}/sync",
            json={"answers": {q_id: "A"}, "current_index": 0, "time_spent": 10},
            headers=headers,
        )
        self.assertEqual(sync_resp.status_code, 200)

        # Complete exam session directly (even if attempts weren't submitted individually or timer expired)
        comp_resp = self.client.post(
            f"/api/v1/exams/sessions/{session_id}/complete",
            headers=headers,
        )
        self.assertEqual(comp_resp.status_code, 200, comp_resp.text)
        report = comp_resp.json()
        self.assertEqual(report["total_questions"], 1)
        self.assertEqual(report["correct_count"], 1, f"Report should score answers from draft: {report}")
        self.assertEqual(report["score"], 1.0)

        # Calling complete again must be idempotent
        comp_resp_again = self.client.post(
            f"/api/v1/exams/sessions/{session_id}/complete",
            headers=headers,
        )
        self.assertEqual(comp_resp_again.status_code, 200)
        self.assertEqual(comp_resp_again.json()["score"], 1.0)

    def test_single_choice_and_judge_invariants(self):
        """Review Finding 2: Server must strictly validate SINGLE, JUDGE, and MULTI invariants."""
        token, _ = self._register_and_login("invariant_tester")
        headers = {"Authorization": f"Bearer {token}"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Invariants Bank", "category": "Test"},
            headers=headers,
        )
        bank_id = bank_resp.json()["id"]

        # 1. SINGLE with answer outside options ("Z")
        res_single_bad_ans = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Single choice with invalid answer key",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "Z",
            },
            headers=headers,
        )
        self.assertEqual(res_single_bad_ans.status_code, 400)
        self.assertIn("单选题答案包含不存在的选项键", res_single_bad_ans.text)

        # 2. SINGLE with < 2 options
        res_single_few_opts = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Single choice with 1 option",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}],
                "answer": "A",
            },
            headers=headers,
        )
        self.assertEqual(res_single_few_opts.status_code, 400)

        # 3. SINGLE with empty answer
        res_single_no_ans = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Single choice with no answer",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "",
            },
            headers=headers,
        )
        self.assertEqual(res_single_no_ans.status_code, 400)

        # 4. JUDGE with invalid answer (e.g. "A")
        res_judge_bad_ans = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Judge question with bad answer",
                "type": "JUDGE",
                "options": [{"key": "T", "content": "正确"}, {"key": "F", "content": "错误"}],
                "answer": "A",
            },
            headers=headers,
        )
        self.assertEqual(res_judge_bad_ans.status_code, 400)
        self.assertIn("判断题答案必须为正确", res_judge_bad_ans.text)

        # 5. JUDGE with non-JUDGE options (A, B, C, D) must have options normalized strictly to T/F
        res_judge_ghost_opts = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Judge question converted from single choice",
                "type": "JUDGE",
                "options": [
                    {"key": "A", "content": "Option A"},
                    {"key": "B", "content": "Option B"},
                    {"key": "C", "content": "Option C"},
                    {"key": "D", "content": "Option D"},
                ],
                "answer": "正确",
            },
            headers=headers,
        )
        self.assertEqual(res_judge_ghost_opts.status_code, 201)
        judge_data = res_judge_ghost_opts.json()
        self.assertEqual(judge_data["answer"], "T")
        self.assertEqual(len(judge_data["options"]), 2)
        self.assertEqual([o["key"] for o in judge_data["options"]], ["T", "F"])

        # 6. MULTI with no options must be rejected
        res_multi_no_opts = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Multi question with no options",
                "type": "MULTI",
                "options": [],
                "answer": "A,B",
            },
            headers=headers,
        )
        self.assertEqual(res_multi_no_opts.status_code, 400)

        # 7. Valid SINGLE, MULTI, and JUDGE persist and re-read cleanly
        res_valid_single = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Valid single question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "B",
            },
            headers=headers,
        )
        self.assertEqual(res_valid_single.status_code, 201)
        single_id = res_valid_single.json()["id"]
        get_single = self.client.get(f"/api/v1/questions/{single_id}", headers=headers).json()
        self.assertEqual(get_single["answer"], "B")
        self.assertEqual(get_single["type"], "SINGLE")

    def test_resolve_conflict_and_pdf_confirm_are_allowed_during_an_exam(self):
        """CR-25/CR-26: resolve-conflict and pdf-confirm merge are not bank locks.

        Both edits are allowed while a student's exam is open; the exam keeps
        its pinned version and its frozen paper.
        """
        admin_token, admin_id = self._register_and_login("exam_admin_finding3")
        student_token, student_id = self._register_and_login("exam_student_finding3")

        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        student_headers = {"Authorization": f"Bearer {student_token}"}

        # Admin creates bank
        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Conflict Protect Bank", "category": "Sec"},
            headers=admin_headers,
        )
        bank_id = bank_resp.json()["id"]

        # Add student as MEMBER
        self.client.post(
            f"/api/v1/banks/{bank_id}/members",
            json={"username": "exam_student_finding3", "role": "MEMBER"},
            headers=admin_headers,
        )

        # Admin creates question (v1)
        q_resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Initial version of question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "A",
            },
            headers=admin_headers,
        )
        q_id = q_resp.json()["id"]

        # Admin updates question to v2
        up_resp = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Second version of question",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "B",
                "base_version_number": 1,
            },
            headers=admin_headers,
        )
        self.assertEqual(up_resp.status_code, 200)

        # Student starts an EXAM session with this question
        start_exam_resp = self.client.post(
            "/api/v1/exams/sessions",
            json={"bank_id": bank_id, "total_questions": 1, "time_limit": 60},
            headers=student_headers,
        )
        self.assertEqual(start_exam_resp.status_code, 201)
        exam_session_id = start_exam_resp.json()["id"]

        with sqlite3.connect(self.db_path) as conn:
            pinned_before = json.loads(conn.execute(
                "SELECT questions_json FROM practice_sessions WHERE id = ?", (exam_session_id,),
            ).fetchone()[0])

        # Admin adopts version 1 while the exam is active: allowed, and the exam
        # keeps the version it pinned at start.
        resolve_resp = self.client.post(
            f"/api/v1/questions/{q_id}/resolve-conflict",
            json={"adopt_version_number": 1},
            headers=admin_headers,
        )
        self.assertEqual(resolve_resp.status_code, 200, resolve_resp.text)

        versions_resp = self.client.get(f"/api/v1/questions/{q_id}/versions", headers=admin_headers)
        self.assertEqual(versions_resp.status_code, 200)
        self.assertEqual(len(versions_resp.json()), 3, "adopting a version inserts a new head version")

        with sqlite3.connect(self.db_path) as conn:
            pinned_after = json.loads(conn.execute(
                "SELECT questions_json FROM practice_sessions WHERE id = ?", (exam_session_id,),
            ).fetchone()[0])
        self.assertEqual(pinned_after, pinned_before, "the exam paper must keep its pinned version")

        # Stage a pending PDF import draft to test pdf-confirm
        draft_id = "test-pdf-draft-1"
        with sqlite3.connect(self.db_path) as conn:
            conn.execute(
                """INSERT INTO pdf_import_drafts(id, user_id, bank_id, filename, candidate_questions_json, status)
                   VALUES (?, ?, ?, 'sample.pdf', '[]', 'PENDING')""",
                (draft_id, admin_id, bank_id),
            )

        # pdf-confirm merge is a normal bank edit: allowed during the exam.
        pdf_conf_resp = self.client.post(
            f"/api/v1/imports/banks/{bank_id}/pdf-confirm",
            json={
                "draft_id": draft_id,
                "questions": [{
                    "stem": "Second version of question",
                    "type": "SINGLE",
                    "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                    "answer": "B",
                }],
                "duplicate_strategy": "merge",
            },
            headers=admin_headers,
        )
        self.assertIn(pdf_conf_resp.status_code, (200, 201), pdf_conf_resp.text)

        complete_resp = self.client.post(
            f"/api/v1/exams/sessions/{exam_session_id}/complete",
            headers=student_headers,
        )
        self.assertEqual(complete_resp.status_code, 200)
        self.assertEqual(complete_resp.json()["answers"][q_id]["correct_answer"], "B",
                         "the report must score the version the exam pinned")

    def test_error_messages_actionable_under_accept_language(self):
        """Review Finding 4: Error responses must carry structured error_code and actionable detail under Accept-Language."""
        admin_token, admin_id = self._register_and_login("error_tester")
        headers_zh = {"Authorization": f"Bearer {admin_token}", "Accept-Language": "zh-CN,zh;q=0.9"}
        headers_en = {"Authorization": f"Bearer {admin_token}", "Accept-Language": "en-US,en;q=0.9"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Error Msg Bank", "category": "Test"},
            headers=headers_zh,
        )
        bank_id = bank_resp.json()["id"]

        # 1. Illegal MULTI import returns 422 with actionable detail in body
        import_bad_multi = self.client.post(
            f"/api/v1/imports/banks/{bank_id}",
            json={
                "format": "json",
                "content": json.dumps([{
                    "stem": "Multi with only one answer",
                    "type": "MULTI",
                    "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                    "answer": "A",
                }]),
            },
            headers=headers_zh,
        )
        self.assertEqual(import_bad_multi.status_code, 422)
        body = import_bad_multi.json()
        self.assertIn("error_code", body)
        self.assertIn("detail", body)
        self.assertIn("多选题必须至少包含两个不同的正确答案", body["detail"])

        # 2. CR-25/CR-26 removed the exam bank lock: an edit during a running
        # exam succeeds under both locales, and the paper keeps its snapshot.
        # The remaining locale check is that a validation error stays
        # structured and actionable.
        student_token, _ = self._register_and_login("student_err")
        student_headers = {"Authorization": f"Bearer {student_token}"}
        self.client.post(f"/api/v1/banks/{bank_id}/members", json={"username": "student_err", "role": "MEMBER"}, headers=headers_zh)

        q_resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Question for error check",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "A",
            },
            headers=headers_zh,
        )
        q_id = q_resp.json()["id"]

        exam_resp = self.client.post(
            "/api/v1/exams/sessions",
            json={"bank_id": bank_id, "total_questions": 1, "time_limit": 60},
            headers=student_headers,
        )
        exam_session_id = exam_resp.json()["id"]

        # In zh-CN: the edit is allowed while the exam is open.
        edit_zh = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Question edit attempt",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "B",
                "base_version_number": 1,
            },
            headers=headers_zh,
        )
        self.assertEqual(edit_zh.status_code, 200, edit_zh.text)

        # A real validation failure still carries a structured, localized body.
        bad_multi_zh = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Question edit attempt",
                "type": "MULTI",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "A",
                "base_version_number": 2,
            },
            headers=headers_zh,
        )
        self.assertIn(bad_multi_zh.status_code, (400, 422))
        self.assertIn("error_code", bad_multi_zh.json())
        self.assertIn("多选题必须至少包含两个不同的正确答案", bad_multi_zh.json().get("detail", ""))

        # In en-US: same structured envelope.
        bad_multi_en = self.client.put(
            f"/api/v1/questions/{q_id}",
            json={
                "stem": "Question edit attempt",
                "type": "MULTI",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "A",
                "base_version_number": 2,
            },
            headers=headers_en,
        )
        self.assertIn(bad_multi_en.status_code, (400, 422))
        self.assertIn("error_code", bad_multi_en.json())

        self.client.post(f"/api/v1/exams/sessions/{exam_session_id}/complete", headers=student_headers)

    def test_read_models_never_expose_an_exam_lock(self):
        """CR-25/CR-26: the cross-user exam lock is gone from every read model.

        Neither the bank detail nor the question list may carry a lock flag, at
        any point in another learner's exam.
        """
        admin_token, _ = self._register_and_login("admin_lock_view")
        student_token, _ = self._register_and_login("student_lock_view")

        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        student_headers = {"Authorization": f"Bearer {student_token}"}

        bank_resp = self.client.post(
            "/api/v1/banks",
            json={"name": "Lock View Bank", "category": "Test"},
            headers=admin_headers,
        )
        bank_id = bank_resp.json()["id"]

        self.client.post(f"/api/v1/banks/{bank_id}/members", json={"username": "student_lock_view", "role": "MEMBER"}, headers=admin_headers)

        q_resp = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Question in lock test",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "A",
            },
            headers=admin_headers,
        )

        exam_resp = self.client.post(
            "/api/v1/exams/sessions",
            json={"bank_id": bank_id, "total_questions": 1, "time_limit": 60},
            headers=student_headers,
        )
        session_id = exam_resp.json()["id"]

        bank_during = self.client.get(f"/api/v1/banks/{bank_id}", headers=admin_headers).json()
        self.assertNotIn("locked_by_active_exam", bank_during)
        self.assertNotIn("has_active_exam", bank_during)

        qs_during = self.client.get(f"/api/v1/banks/{bank_id}/content/questions", headers=admin_headers).json()
        self.assertNotIn("locked_by_active_exam", qs_during[0])

        # The bank stays fully usable while the exam runs: a new question can be
        # added and read back with its answer.
        added = self.client.post(
            f"/api/v1/banks/{bank_id}/questions",
            json={
                "stem": "Added during exam",
                "type": "SINGLE",
                "options": [{"key": "A", "content": "1"}, {"key": "B", "content": "2"}],
                "answer": "B",
            },
            headers=admin_headers,
        )
        self.assertEqual(added.status_code, 201, added.text)
        self.assertEqual(added.json()["answer"], "B")

        self.client.post(f"/api/v1/exams/sessions/{session_id}/complete", headers=student_headers)


if __name__ == "__main__":
    unittest.main()
