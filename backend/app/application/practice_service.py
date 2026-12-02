from backend.app.domain.learning.scoring import score_answer


EXAM_TIME_EXPIRED = "EXAM_TIME_EXPIRED"


class ExamTimeExpiredError(ValueError):
    """An answer/draft arrived after the exam deadline.

    The server must never extend the deadline or score answers that arrived
    late. The stable ``EXAM_TIME_EXPIRED`` marker lets the client treat this as
    terminal (stop the offline retry loop) and fetch the final report from the
    answers the server already holds, instead of retrying forever.
    """

    code = EXAM_TIME_EXPIRED

    def __init__(self, message: str | None = None):
        super().__init__(message or f"模考时间已到，已超时，请交卷 [{EXAM_TIME_EXPIRED}]")



def _has_meaningful_answer(value) -> bool:
    """Blank drafts (empty string/list/dict) must not become scored attempts."""
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, tuple, set, dict)):
        return len(value) > 0
    return True


class PracticeService:
    def __init__(self, practices, questions, banks=None, exams=None):
        self.practices = practices
        self.questions = questions
        self.banks = banks
        self.exams = exams

    def _candidate_questions_for_bank(self, mode: str, bank_id: str, user_id: str) -> list[dict]:
        if mode == "ELIMINATION":
            return self.questions.list_for_elimination(bank_id, user_id)
        if mode == "MISTAKE":
            mistakes = self.practices.list_mistakes(user_id, bank_id)
            mistake_qids = {m["question_id"] for m in mistakes if not m.get("is_cleared")}
            return [q for q in self.questions.list_for_bank(bank_id, user_id) if q["id"] in mistake_qids]
        if mode == "FSRS":
            dues = self.practices.list_due_reviews(user_id, bank_id)
            due_qids = {d["question_id"] for d in dues}
            return [q for q in self.questions.list_for_bank(bank_id, user_id) if q["id"] in due_qids]
        if mode == "WEAK":
            # An explicit weak-point drill is an active choice, not a due-date
            # schedule: every flagged question is eligible, whether or not its
            # FSRS card has come due. FSRS itself stays the scheduler for FSRS
            # sessions; this mode only decides the target set.
            weak = self.practices.list_weak_questions(user_id, bank_id)
            weak_qids = {w["question_id"] for w in weak}
            return [q for q in self.questions.list_for_bank(bank_id, user_id) if q["id"] in weak_qids]
        return self.questions.list_for_bank(bank_id, user_id)

    def start_session(
        self,
        user_id: str,
        bank_id: str,
        mode: str = "PRACTICE",
        total_questions: int = 0,
        time_limit: int = 0,
        exam_profile_id: str | None = None,
        blueprint_id: str | None = None,
        question_ids: list[str] | None = None,
        config: dict | None = None,
        record_mistakes: bool | None = None,
        bank_ids: list[str] | None = None,
    ) -> dict:
        """Start a session.

        ``bank_ids`` lets a scoped review (due/mistakes/killed/plan) span several
        banks in one session. The primary ``bank_id`` remains the session's
        display/report context; every bank in the set is permission-checked.
        """
        requested_banks: list[str] = []
        for bid in [bank_id, *(bank_ids or [])]:
            if bid and bid not in requested_banks:
                requested_banks.append(bid)
        bank_rows: dict[str, dict] = {}
        if self.banks:
            for bid in requested_banks:
                row = self.banks.get_for_user(bid, user_id)
                if not row:
                    raise LookupError("question bank not found")
                bank_rows[bid] = row

        candidate_questions: list[dict] = []
        seen_ids: set[str] = set()
        for bid in requested_banks:
            for item in self._candidate_questions_for_bank(mode, bid, user_id):
                if item["id"] in seen_ids:
                    continue
                seen_ids.add(item["id"])
                candidate_questions.append(item)

        # EE-001: Dynamic exam blueprint assembly and section-based question selection
        blueprint_dict = None
        if blueprint_id and self.exams:
            saved_bp = self.exams.get_blueprint(user_id, blueprint_id)
            if saved_bp and saved_bp.get("blueprint"):
                from backend.app.domain.exams.blueprint import select_questions_by_blueprint
                blueprint_dict = saved_bp["blueprint"]
                candidate_questions = select_questions_by_blueprint(candidate_questions, blueprint_dict, total_questions)

        if question_ids is not None:
            allowed_map = {q["id"]: q for q in candidate_questions}
            questions = [allowed_map[qid] for qid in question_ids if qid in allowed_map]
        else:
            questions = candidate_questions

        selected = questions if blueprint_id else (questions[:total_questions] if total_questions > 0 else questions)
        if not selected:
            # A bank with nothing in it cannot produce a paper; every mode must
            # refuse, or the practice page opens onto an empty session. A bank
            # that has questions but none matching the request keeps the old
            # behaviour (the caller may still show an empty scoped session).
            empty_bank = bool(bank_rows) and all(
                int(row.get("question_count") or 0) == 0 for row in bank_rows.values()
            )
            if empty_bank or mode in ("MISTAKE", "FSRS", "WEAK", "ELIMINATION") or question_ids is not None:
                raise ValueError("当前题库没有符合条件的题目")
        question_refs = []
        for item in selected:
            ref = {"question_id": item["id"], "version_id": item["version_id"], "bank_id": item["bank_id"]}
            if item.get("points") is not None:
                ref["points"] = float(item["points"])
            question_refs.append(ref)

        session_config = dict(config or {})
        session_config["bank_ids"] = requested_banks
        if record_mistakes is not None:
            session_config["record_mistakes"] = record_mistakes
        elif mode == "EXAM" and blueprint_dict and "record_mistakes" in blueprint_dict:
            # Persist the blueprint's learning-impact choice on the session so
            # stats, new-question usage and review scheduling share one source.
            session_config["record_mistakes"] = bool(blueprint_dict["record_mistakes"])

        return self.practices.create_session(
            user_id, bank_id, mode, len(selected), time_limit, exam_profile_id, blueprint_id, question_refs,
            config=session_config,
        )

    def list_active_sessions(self, user_id: str, mode: str | None = None) -> list[dict]:
        import json
        raw = self.practices.list_active_sessions(user_id, mode)
        sessions = []
        for s in raw:
            answers = json.loads(s.get("answers_json") or "{}")
            questions = json.loads(s.get("questions_json") or "[]")
            bank = self.banks.get_for_user(s["bank_id"], user_id) if self.banks else None
            sessions.append({
                "id": s["id"],
                "bank_id": s["bank_id"],
                "bank_name": bank.get("name") if bank else "未知题库",
                "mode": s["mode"],
                "total_questions": s["total_questions"] or len(questions),
                "answered_count": len(answers),
                "time_spent": s.get("time_spent", 0),
                "time_limit": s.get("time_limit", 0),
                "current_index": s.get("current_index", 0),
                "created_at": s.get("created_at"),
                "updated_at": s.get("updated_at"),
            })
        return sessions

    def abandon_session(self, user_id: str, session_id: str) -> dict:
        success = self.practices.abandon_session(session_id, user_id)
        if not success:
            raise LookupError("practice session not found or already completed")
        return {"status": "abandoned", "session_id": session_id}

    def abandon_all_sessions(self, user_id: str) -> dict:
        count = self.practices.abandon_all_sessions(user_id)
        return {"status": "abandoned_all", "count": count}

    def _exam_expired(self, session: dict) -> bool:
        """Whether the exam's hard deadline (plus the fixed 60s grace) has passed."""
        if session.get("mode") != "EXAM":
            return False
        try:
            limit_sec = int(session.get("time_limit") or 0) * 60
        except (TypeError, ValueError):
            return False
        if limit_sec <= 0:
            return False
        created_at_str = session.get("created_at")
        if not created_at_str:
            return False
        from datetime import datetime, timezone
        try:
            created_dt = datetime.fromisoformat(str(created_at_str).replace("Z", "+00:00"))
            if created_dt.tzinfo is None:
                created_dt = created_dt.replace(tzinfo=timezone.utc)
            elapsed_sec = (datetime.now(timezone.utc) - created_dt).total_seconds()
        except Exception:
            return False
        # The answer window ends at the deadline. The server never extends it,
        # so a delayed or offline draft cannot keep scoring after time is up.
        return elapsed_sec >= limit_sec

    def _check_exam_timeout(self, session: dict):
        if self._exam_expired(session):
            raise ExamTimeExpiredError()

    def _resolve_session_question(self, session: dict, version_ref: dict):
        """Resolve the pinned question version for an in-progress session.

        The session snapshot is authoritative: questions can be moved between
        banks or archived after the session starts, and that must not break the
        member's ongoing practice nor change where the attempt is attributed.
        """
        user_id = session.get("user_id")
        question = None
        getter = getattr(self.questions, "get_version_for_session", None)
        if getter is not None and session.get("id"):
            question = getter(version_ref["question_id"], version_ref["version_id"], user_id, session["id"])
        if question is None:
            question = self.questions.get_version_for_user(version_ref["question_id"], version_ref["version_id"], user_id)
        if not question:
            return None
        attribution_bank = version_ref.get("bank_id") or session.get("bank_id")
        if attribution_bank:
            question = {**question, "bank_id": attribution_bank}
        return question

    def submit_attempt(
        self,
        user_id: str,
        session_id: str,
        question_id: str,
        user_answer,
        fsrs_rating: int | None = None,
        mistake_cause: str | None = None,
        client_attempt_id: str | None = None,
    ):
        if client_attempt_id is not None:
            if not isinstance(client_attempt_id, str) or not client_attempt_id.strip() or len(client_attempt_id.strip()) > 200:
                raise ValueError("client_attempt_id must be a non-empty string of at most 200 characters")
        session = self.practices.get_session(session_id, user_id)
        if not session:
            raise LookupError("practice session not found")
        if session.get("is_completed"):
            raise ValueError("session already completed")
        self._check_exam_timeout(session)
        snapshot = __import__("json").loads(session.get("questions_json") or "[]")
        version_ref = next((item for item in snapshot if item["question_id"] == question_id), None)
        if not version_ref:
            raise LookupError("question not in this session")
        question = self._resolve_session_question(session, version_ref)
        if not question:
            raise LookupError("question not found in session bank")
        result = score_answer(question["type"], user_answer, question["answer"])
        if fsrs_rating is not None:
            if fsrs_rating not in {1, 2, 3, 4}:
                raise ValueError("rating must be Again(1), Hard(2), Good(3), or Easy(4)")
            if result["correctness"] == "INCORRECT" and fsrs_rating != 1:
                raise ValueError("答错时 FSRS 评级必须为 Again(1)")
            if result["correctness"] == "PARTIAL" and fsrs_rating > 2:
                raise ValueError("部分得分最多只能选择 Hard(2)")
        saved = self.practices.save_attempt(
            user_id, session, question, user_answer, result, fsrs_rating, mistake_cause,
            client_attempt_id=client_attempt_id,
        )
        if session["mode"] == "EXAM":
            return {
                "id": saved["id"],
                "session_id": session_id,
                "question_id": question_id,
                "user_answer": user_answer,
                "feedback_available": False,
            }
        return {**saved, "feedback_available": True}

    def review_answer(self, user_id: str, question_id: str, user_answer, rating: int, mistake_cause: str | None = None) -> dict:
        if rating not in {1, 2, 3, 4}:
            raise ValueError("rating must be Again(1), Hard(2), Good(3), or Easy(4)")
        question = self.questions.get_for_user(question_id, user_id)
        if not question:
            raise LookupError("question not found")
        result = score_answer(question["type"], user_answer, question["answer"])
        if result["correctness"] == "INCORRECT" and rating != 1:
            raise ValueError("答错时 FSRS 评级必须为 Again(1)")
        if result["correctness"] == "PARTIAL" and rating > 2:
            raise ValueError("部分得分最多只能选择 Hard(2)")
        session = self.practices.create_session(
            user_id,
            question["bank_id"],
            "FSRS",
            1,
            question_refs=[{"question_id": question["id"], "version_id": question["version_id"], "bank_id": question["bank_id"]}],
        )
        attempt_res = self.submit_attempt(user_id, session["id"], question_id, user_answer, rating, mistake_cause)
        self.complete_session(user_id, session["id"])
        return attempt_res

    def update_mistake_cause(self, user_id: str, question_id: str, mistake_cause: str) -> dict:
        return self.practices.update_mistake_cause(user_id, question_id, mistake_cause)

    def get_session(self, user_id: str, session_id: str) -> dict:
        session = self.practices.get_session(session_id, user_id)
        if not session:
            raise LookupError("practice session not found")
        session["answers"] = __import__("json").loads(session.get("answers_json") or "{}")
        session["flags"] = __import__("json").loads(session.get("flags_json") or "[]")
        session["is_completed"] = bool(session.get("is_completed"))
        # Additive contract: an unfinished exam whose deadline has passed cannot
        # accept more answers. The client should stop retrying and complete the
        # session with the server-held answers; local unsent answers stay local.
        session["is_expired"] = self._exam_expired(session)
        snapshot = __import__("json").loads(session.get("questions_json") or "[]")
        session.pop("user_id", None)
        session.pop("answers_json", None)
        session.pop("flags_json", None)
        session.pop("questions_json", None)
        session.pop("result_json", None)
        session["questions"] = self.questions.list_for_snapshot(snapshot, user_id, session_id=session.get("id"))
        # A blueprint section's full mark is pinned on the session snapshot at
        # start time. Re-expose it so the exam paper and the report agree even
        # if the profile is edited later.
        points_by_qid = {
            ref["question_id"]: ref.get("points")
            for ref in snapshot
            if ref.get("points") is not None
        }
        if points_by_qid:
            for question in session["questions"]:
                if question.get("id") in points_by_qid:
                    question["points"] = points_by_qid[question["id"]]
        session["question_ids"] = [q["id"] for q in session["questions"]]
        if session["mode"] == "EXAM" and not session["is_completed"]:
            for question in session["questions"]:
                question.pop("answer", None)
                question.pop("explanation", None)
            session["answers"] = {
                question_id: (
                    {key: value for key, value in answer.items() if key in {"answer", "user_answer"}}
                    if isinstance(answer, dict)
                    else answer
                )
                for question_id, answer in session["answers"].items()
            }
        return session

    def sync_draft(self, user_id: str, session_id: str, payload: dict) -> dict:
        sess = self.practices.get_session(session_id, user_id)
        if sess:
            self._check_exam_timeout(sess)
        updated = self.practices.update_draft(
            user_id, session_id, payload.get("current_index"), payload.get("answers"),
            payload.get("flags"), payload.get("time_spent"), payload.get("base_answers"),
        )
        if not updated:
            raise LookupError("practice session not found")
        session = self.get_session(user_id, session_id)
        session["has_conflict"] = updated.get("has_conflict", False)
        session["conflicts"] = updated.get("conflicts", [])
        return session

    def toggle_flag(self, user_id: str, session_id: str, question_id: str) -> list[str]:
        sess = self.practices.get_session(session_id, user_id)
        if sess:
            self._check_exam_timeout(sess)
        flags = self.practices.toggle_flag(user_id, session_id, question_id)
        if flags is None:
            raise LookupError("practice session not found")
        return flags

    _SUBJECTIVE_TYPES = {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}

    def _schedule_exam_reviews(self, user_id: str, session: dict, attempts: list[dict]) -> None:
        """Send a completed exam's objective mistakes into the FSRS queue.

        Only called on the active -> completed transition. Per-answer handling
        skips exams entirely, so this is the single point where mock-exam
        outcomes affect future review scheduling.
        """
        if session.get("mode") != "EXAM":
            return
        if not self.practices.record_mistakes_for_session(user_id, session):
            return
        for attempt in attempts:
            question_type = str(attempt.get("type", "SINGLE")).upper()
            if question_type in self._SUBJECTIVE_TYPES:
                continue
            record = self.practices.learning_record(user_id, attempt["question_id"])
            prior_mistakes = int(record.get("mistake_count") or 0) if record else 0
            self.practices.schedule_exam_review(
                user_id,
                attempt["question_id"],
                attempt["correctness"],
                prior_mistakes > 0,
            )

    def complete_session(self, user_id: str, session_id: str, finish_reason: str | None = None) -> dict:
        if finish_reason is not None and finish_reason not in {"manual", "timeout"}:
            raise ValueError("finish_reason must be 'manual' or 'timeout'")
        raw_session = self.practices.get_session(session_id, user_id)
        if not raw_session:
            raise LookupError("practice session not found")

        # A completed session keeps its original outcome verbatim. Re-scoring it
        # would let later question edits (or a lost response retry) change a
        # historical report.
        if raw_session.get("is_completed") and raw_session.get("report") is not None:
            return raw_session["report"]

        was_active = (
            raw_session.get("status", "active") == "active"
            and not raw_session.get("is_completed")
        )

        # If not yet completed, score and save any unsubmitted answers from draft before marking complete
        if not raw_session.get("is_completed"):
            attempts = self.practices.list_attempts(user_id, session_id)
            latest = {attempt["question_id"]: attempt for attempt in attempts}
            import json
            answers_map = json.loads(raw_session.get("answers_json") or "{}")
            if answers_map:
                snapshot = json.loads(raw_session.get("questions_json") or "[]")
                for q_id, ans_val in answers_map.items():
                    if q_id not in latest:
                        raw_ans = ans_val.get("user_answer", ans_val.get("answer")) if isinstance(ans_val, dict) else ans_val
                        if _has_meaningful_answer(raw_ans):
                            v_ref = next((item for item in snapshot if item["question_id"] == q_id), None)
                            if v_ref:
                                question = self._resolve_session_question(raw_session, v_ref)
                                if question:
                                    scored = score_answer(question["type"], raw_ans, question["answer"])
                                    self.practices.save_attempt(user_id, raw_session, question, raw_ans, scored, None, None)

        session = self.practices.complete(user_id, session_id)
        if not session:
            raise LookupError("practice session not found")
        attempts = self.practices.list_attempts(user_id, session_id)
        latest = {}
        for attempt in attempts:
            latest[attempt["question_id"]] = attempt
        attempts = list(latest.values())
        blueprint = None
        if session["mode"] == "EXAM" and session.get("blueprint_id") and self.exams:
            saved_blueprint = self.exams.get_blueprint(user_id, session["blueprint_id"])
            blueprint = saved_blueprint.get("blueprint") if saved_blueprint else None
        snapshot = __import__("json").loads(session.get("questions_json") or "[]")
        points_by_qid: dict[str, float] = {}
        for ref in snapshot:
            if ref.get("points") is not None:
                try:
                    points_by_qid[ref["question_id"]] = max(0.0, float(ref["points"]))
                except (TypeError, ValueError):
                    points_by_qid[ref["question_id"]] = 1.0
        grading = {"score": 0.0, "raw_score": 0.0}
        if session["mode"] == "EXAM":
            from backend.app.domain.exams.grading import grade_report
            grading = grade_report(attempts, blueprint, points_by_qid)
            total_score = grading["score"]
        else:
            total_score = round(sum(float(value.get("score_ratio") or 0) for value in attempts), 2)
            grading = {"score": total_score, "raw_score": total_score}
        correct_count = sum(1 for value in attempts if value.get("correctness") == "CORRECT")
        partial_count = sum(1 for value in attempts if value.get("correctness") == "PARTIAL")
        incorrect_count = sum(1 for value in attempts if value.get("correctness") == "INCORRECT")
        unanswered_count = max(0, int(session["total_questions"]) - len(attempts))
        type_stats = {}
        tag_stats = {}
        for attempt in attempts:
            bucket = type_stats.setdefault(attempt["type"], {"attempted": 0, "correct": 0, "partial": 0, "incorrect": 0})
            bucket["attempted"] += 1
            status = attempt["correctness"].lower()
            if status in bucket:
                bucket[status] += 1
            for tag in attempt.get("tags", []):
                tag_bucket = tag_stats.setdefault(tag, {"attempted": 0, "correct": 0, "partial": 0, "incorrect": 0})
                tag_bucket["attempted"] += 1
                if status in tag_bucket:
                    tag_bucket[status] += 1
        answers = {
            item["question_id"]: {
                "user_answer": item["user_answer"],
                "correct_answer": item["correct_answer"],
                "score_ratio": item["score_ratio"],
                "score": round(float(item["score_ratio"] or 0) * points_by_qid.get(item["question_id"], 1.0), 2),
                "points": points_by_qid.get(item["question_id"], 1.0),
                "correctness": item["correctness"],
                "mastery_status": item["mastery_status"],
                "explanation": item["explanation"],
            }
            for item in attempts
        }
        questions_in_session = self.questions.list_for_snapshot(snapshot, user_id, session_id=session.get("id")) if hasattr(self.questions, "list_for_snapshot") else []
        if session["mode"] == "EXAM":
            # The report's review section must also cover blank questions, so
            # expose the standard answer for every question without an attempt.
            for question in questions_in_session:
                if question.get("id") in answers:
                    continue
                answers[question["id"]] = {
                    "user_answer": None,
                    "correct_answer": question.get("answer"),
                    "score_ratio": 0.0,
                    "score": 0.0,
                    "points": points_by_qid.get(question["id"], 1.0),
                    "correctness": "UNANSWERED",
                    "mastery_status": "UNSEEN",
                    "explanation": question.get("explanation"),
                }
        if questions_in_session:
            objective_questions = [q for q in questions_in_session if str(q.get("type", "SINGLE")).upper() not in {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}]
            objective_total = len(objective_questions)
            objective_full_score = round(sum(points_by_qid.get(q["id"], 1.0) for q in objective_questions), 2)
            paper_full_score = round(sum(points_by_qid.get(q["id"], 1.0) for q in questions_in_session), 2)
            ungraded_subjective_count = len(questions_in_session) - objective_total
        else:
            subjective_attempts = sum(1 for a in attempts if str(a.get("type", "SINGLE")).upper() in {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"})
            objective_total = max(0, int(session.get("total_questions", 0)) - subjective_attempts)
            objective_full_score = round(sum(points_by_qid.get(a["question_id"], 1.0) for a in attempts if str(a.get("type", "SINGLE")).upper() not in {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}), 2)
            paper_full_score = round(sum(points_by_qid.get(a["question_id"], 1.0) for a in attempts), 2)
            ungraded_subjective_count = subjective_attempts

        answered_objective_count = sum(
            1 for a in attempts
            if str(a.get("type", "SINGLE")).upper() not in {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}
        )
        answered_correct_count = sum(
            1 for a in attempts
            if a.get("correctness") == "CORRECT"
            and str(a.get("type", "SINGLE")).upper() not in {"ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}
        )
        accuracy = round(correct_count / objective_total * 100, 2) if objective_total > 0 else None
        answered_accuracy = round(answered_correct_count / answered_objective_count * 100, 2) if answered_objective_count > 0 else None
        score_rate = round(grading["score"] / objective_full_score * 100, 2) if objective_full_score > 0 else None
        report = {
            "session_id": session_id,
            "bank_id": session["bank_id"],
            "bank_ids": __import__("json").loads(session.get("config_json") or "{}").get("bank_ids") or [session["bank_id"]],
            "mode": session["mode"],
            "exam_profile_id": session.get("exam_profile_id"),
            "blueprint_id": session.get("blueprint_id"),
            "is_completed": True,
            "finish_reason": finish_reason or "manual",
            "started_at": session.get("created_at"),
            "completed_at": session.get("completed_at"),
            "total_questions": session["total_questions"],
            "objective_total": objective_total,
            "objective_full_score": objective_full_score,
            "paper_full_score": paper_full_score,
            "answered_objective_count": answered_objective_count,
            "answered_correct_count": answered_correct_count,
            "ungraded_subjective_count": ungraded_subjective_count,
            "answered_count": len(attempts),
            "correct_count": correct_count,
            "partial_count": partial_count,
            "incorrect_count": incorrect_count,
            "unanswered_count": unanswered_count,
            "score": total_score,
            "raw_score": grading["raw_score"],
            "score_rate": score_rate,
            "accuracy": accuracy,
            "answered_accuracy": answered_accuracy,
            "time_spent": int(session.get("time_spent") or 0),
            "type_stats": type_stats,
            "tag_stats": tag_stats,
            "answers": answers,
        }
        self.practices.save_result(user_id, session_id, report)
        if was_active:
            self._schedule_exam_reviews(user_id, session, attempts)
        return report
