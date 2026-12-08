from backend.app.domain.learning import preset as preset_rules
from backend.app.domain.learning import scope as scope_rules
from backend.app.domain.learning.scoring import score_answer


EXAM_TIME_EXPIRED = "EXAM_TIME_EXPIRED"


class EmptyScopeError(ValueError):
    """A scoped request matched no question, so no session may be created.

    Kept distinct from the generic ``ValueError`` (an empty bank, for example)
    so the API can answer 422 for a filter that is valid but empty, without
    changing the established status of the other refusal paths.
    """


class ExamTimeExpiredError(ValueError):
    """An answer/draft arrived after the exam deadline (plus grace window).

    The server must never extend the deadline or score answers that arrived
    late. The stable ``EXAM_TIME_EXPIRED`` marker lets the client treat this as
    terminal (stop the offline retry loop) and fetch the final report from the
    answers the server already holds, instead of retrying forever.
    """

    code = EXAM_TIME_EXPIRED

    def __init__(self, message: str | None = None):
        super().__init__(message or f"模考时间已到，已超时，请交卷 [{EXAM_TIME_EXPIRED}]")


class SessionConflictError(ValueError):
    """A same-mode session is still active, so no new one may be created.

    CR-14 / I12: the conflict is decided by ``mode`` alone (Practice and Mock
    coexist), never by the chosen scope, and it is the server's decision — the
    client dialog is only a convenience. ``sessions`` carries the blocking
    rows so the client can offer 继续 / 结束并新建 / 取消 without a second
    round-trip.
    """

    code = "SESSION_ACTIVE_CONFLICT"

    def __init__(self, sessions: list[dict]):
        self.sessions = sessions
        super().__init__("同模式已有未完成会话")



def _report_scope(config: dict) -> dict:
    """The scope a stored report exposes, always as the four-key dict.

    Historical sessions stored ``scope`` as a bare string ("all", "weak", ...)
    before the config was normalised. A report must stay readable, so the
    legacy spelling is converted instead of surfacing as an empty tag: a string
    preset means "no explicit filter", and an older dict is echoed as-is.
    """
    scope = config.get("scope") if isinstance(config, dict) else None
    if isinstance(scope, dict):
        return scope_rules.describe_scope(scope)
    return scope_rules.describe_scope({})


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

    def _candidate_questions_for_bank(self, family: str, bank_id: str, user_id: str) -> list[dict]:
        """The named candidate set a review preset (or mode) draws from.

        ``family`` is not the session mode: the 薄弱 view practises with
        ``PRACTICE`` but still draws only from the weak flags (BR-238), while a
        due/mistake/killed family draws from the matching server set. Anything
        else is the whole accessible bank.
        """
        if family == "killed":
            return self.questions.list_for_elimination(bank_id, user_id)
        if family == "mistakes":
            wanted = {m["question_id"] for m in self.practices.list_mistakes(user_id, bank_id) if not m.get("is_cleared")}
        elif family == "due":
            wanted = {d["question_id"] for d in self.practices.list_due_reviews(user_id, bank_id)}
        elif family == "weak":
            wanted = {w["question_id"] for w in self.practices.list_weak_questions(user_id, bank_id)}
        else:
            return self.questions.list_for_bank(bank_id, user_id)
        # The bank listing owns visibility (access, archived, latest version);
        # intersecting with it keeps one question row shape for every family.
        return [q for q in self.questions.list_for_bank(bank_id, user_id) if q["id"] in wanted]

    def _chapters_for_banks(self, requested_banks: list[str], user_id: str) -> list[dict]:
        if not self.banks:
            return []
        chapters: list[dict] = []
        for bid in requested_banks:
            try:
                chapters.extend(self.banks.list_chapters(bid, user_id) or [])
            except Exception:
                continue
        return chapters

    def _apply_scope(self, questions: list[dict], requested_banks: list[str], user_id: str, scope: dict) -> list[dict]:
        """Narrow the candidate set to the configurator's scope.

        Applied before the explicit ``question_ids`` allow-list and before
        truncation: a scope is a real restriction, not a display hint, and an
        empty result must reach the caller's refusal path instead of quietly
        falling back to the whole bank.
        """
        if not scope_rules.has_scope(scope):
            return questions
        expanded = scope_rules.expand_chapters(
            self._chapters_for_banks(requested_banks, user_id),
            scope.get("chapter_ids") or [],
        )
        tag_lookup: dict[str, list[str]] = {}
        if scope.get("tag_ids"):
            getter = getattr(self.questions, "tag_ids_for_versions", None)
            if getter is not None:
                tag_lookup = getter([q.get("version_id") for q in questions])
        result = []
        for question in questions:
            version_tags = tag_lookup.get(question.get("version_id"))
            if scope_rules.question_in_scope(question, scope, expanded, version_tags):
                result.append(question)
        return result

    def _plan_session(
        self,
        user_id: str,
        bank_id: str,
        mode: str = "PRACTICE",
        total_questions: int = 0,
        blueprint_id: str | None = None,
        question_ids: list[str] | None = None,
        config: dict | None = None,
        bank_ids: list[str] | None = None,
    ) -> dict:
        """Resolve one request into the exact paper it would create.

        Creation and preview both call this, so the configurator's number and
        the session it starts are produced by the same code: the candidate set
        (preset family -> scope -> explicit allow-list -> truncation) exists in
        exactly one place.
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

        family = preset_rules.candidate_family(mode, config)
        candidate_questions: list[dict] = []
        seen_ids: set[str] = set()
        for bid in requested_banks:
            for item in self._candidate_questions_for_bank(family, bid, user_id):
                if item["id"] in seen_ids:
                    continue
                seen_ids.add(item["id"])
                candidate_questions.append(item)

        # EE-001: Dynamic exam blueprint assembly and section-based question selection
        if blueprint_id and self.exams:
            saved_bp = self.exams.get_blueprint(user_id, blueprint_id)
            if saved_bp and saved_bp.get("blueprint"):
                from backend.app.domain.exams.blueprint import select_questions_by_blueprint
                candidate_questions = select_questions_by_blueprint(candidate_questions, saved_bp["blueprint"], total_questions)

        requested_scope = scope_rules.normalize_scope(config)
        candidate_questions = self._apply_scope(candidate_questions, requested_banks, user_id, requested_scope)

        if question_ids is not None:
            allowed_map = {q["id"]: q for q in candidate_questions}
            questions = [allowed_map[qid] for qid in question_ids if qid in allowed_map]
        else:
            questions = candidate_questions

        selected = questions if blueprint_id else (questions[:total_questions] if total_questions > 0 else questions)
        # Random order is an explicit learner choice; the default stays the
        # stable sequential order so resuming and planning remain predictable.
        if str((config or {}).get("order") or "").upper() == "RANDOM" and len(selected) > 1:
            import random
            selected = list(selected)
            random.SystemRandom().shuffle(selected)
        return {
            "requested_banks": requested_banks,
            "bank_rows": bank_rows,
            "family": family,
            "requested_scope": requested_scope,
            "candidate_count": len(questions),
            "selected": selected,
        }

    def _refuse_empty_paper(self, plan: dict, question_ids: list[str] | None) -> None:
        """A request that resolves to no question must be refused, never widened.

        A valid scope that matches nothing is its own refusal (422). An empty
        preset candidate set (due / mistakes / weak / killed), an empty bank or
        an explicit allow-list that intersects nothing is the established 400
        -- the weak preset must join that list, or a weak practice with nothing
        in it would silently open the whole bank instead.
        """
        if scope_rules.has_scope(plan["requested_scope"]):
            raise EmptyScopeError("当前筛选条件下没有符合条件的题目")
        bank_rows = plan["bank_rows"]
        empty_bank = bool(bank_rows) and all(
            int(row.get("question_count") or 0) == 0 for row in bank_rows.values()
        )
        if empty_bank or plan["family"] != "all" or question_ids is not None:
            raise ValueError("当前题库没有符合条件的题目")

    def preview_session(
        self,
        user_id: str,
        bank_id: str,
        mode: str = "PRACTICE",
        total_questions: int = 0,
        question_ids: list[str] | None = None,
        config: dict | None = None,
        bank_ids: list[str] | None = None,
    ) -> dict:
        """Report the real size of the paper a start would create.

        The configurator must not compute this itself: a bank-wide count would
        promise a review preset more questions than its candidate set holds.
        Preview never creates a session and never refuses an empty result -- an
        empty set is a fact the caller shows (0, start disabled).
        """
        plan = self._plan_session(
            user_id, bank_id, mode, total_questions, None, question_ids, config, bank_ids,
        )
        requested_scope = plan["requested_scope"]
        return {
            "mode": str(mode or "PRACTICE").strip().upper(),
            "preset": preset_rules.canonical_preset(mode, config),
            "family": plan["family"],
            "count": plan["candidate_count"],
            "selected_count": len(plan["selected"]),
            "scope": scope_rules.describe_scope(requested_scope) if scope_rules.has_scope(requested_scope) else {},
            "available": True,
        }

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
        plan = self._plan_session(
            user_id, bank_id, mode, total_questions, blueprint_id, question_ids, config, bank_ids,
        )
        selected = plan["selected"]
        if not selected:
            self._refuse_empty_paper(plan, question_ids)
        question_refs = [
            {"question_id": item["id"], "version_id": item["version_id"], "bank_id": item["bank_id"]}
            for item in selected
        ]

        # One canonical session config at every write point: the bank set, the
        # preset marker the learner chose and the normalized scope. ``scope`` is
        # always a dict (empty when nothing was filtered), so a report can tell
        # "no restriction" apart from a legacy string without guessing.
        requested_scope = plan["requested_scope"]
        session_config = dict(config or {})
        session_config["bank_ids"] = plan["requested_banks"]
        session_config["preset"] = preset_rules.canonical_preset(mode, config)
        session_config["scope"] = (
            scope_rules.describe_scope(requested_scope) if scope_rules.has_scope(requested_scope) else {}
        )
        if record_mistakes is not None:
            session_config["record_mistakes"] = record_mistakes

        # CR-14 / I12: every creation entry (practice, review queue, exam) goes
        # through the same atomic gate. The conflict is decided inside the write
        # transaction, so two concurrent starts cannot both succeed.
        session, active = self.practices.create_session_unless_conflict(
            user_id, bank_id, mode, len(selected), time_limit, exam_profile_id, blueprint_id, question_refs,
            config=session_config,
        )
        if session is None:
            self._raise_conflict(active, user_id)
        return session

    def list_active_sessions(self, user_id: str, mode: str | None = None) -> list[dict]:
        raw = self.practices.list_active_sessions(user_id, mode)
        return [self._describe_session_row(s, user_id) for s in raw]

    def _describe_session_row(self, s: dict, user_id: str) -> dict:
        """The display shape shared by the active list and a conflict answer."""
        import json
        answers = json.loads(s.get("answers_json") or "{}")
        questions = json.loads(s.get("questions_json") or "[]")
        bank = self.banks.get_for_user(s["bank_id"], user_id) if self.banks else None
        return {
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
        }

    def _raise_conflict(self, active: list[dict], user_id: str) -> None:
        raise SessionConflictError([self._describe_session_row(row, user_id) for row in active])

    def list_history(self, user_id: str, mode: str | None = None, limit: int = 20) -> list[dict]:
        """Finished sessions with the report each one stored at completion.

        Reports are historical facts; this reads them verbatim. Sessions that
        were abandoned are excluded because they never produced an outcome.
        """
        rows = self.practices.list_finished_sessions(user_id, mode, limit)
        banks: dict[str, str] = {}
        out = []
        for row in rows:
            bid = row["bank_id"]
            if bid not in banks:
                bank = self.banks.get_for_user(bid, user_id) if self.banks else None
                banks[bid] = (bank or {}).get("name") or ""
            report = row.get("report") or {}
            out.append({
                "id": row["id"],
                "bank_id": bid,
                "bank_name": banks.get(bid) or "",
                "mode": row["mode"],
                "status": row.get("status") or "",
                "total_questions": int(row.get("total_questions") or 0),
                "answered_count": int(report.get("answered_count") or 0),
                "correct_count": int(report.get("correct_count") or 0),
                "accuracy": report.get("accuracy"),
                "score": report.get("score"),
                "time_spent": int(row.get("time_spent") or report.get("time_spent") or 0),
                "has_report": bool(report),
                "created_at": row.get("created_at"),
                "completed_at": row.get("completed_at") or row.get("updated_at"),
            })
        return out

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
        return elapsed_sec > limit_sec + 60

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
        # The review queue is a session creation entry like any other (CR-14):
        # it must not stack a second active FSRS session behind one already
        # running. Validation above runs first, so an invalid rating keeps its
        # established 422 instead of being reported as a conflict.
        session, active = self.practices.create_session_unless_conflict(
            user_id,
            question["bank_id"],
            "FSRS",
            1,
            question_refs=[{"question_id": question["id"], "version_id": question["version_id"], "bank_id": question["bank_id"]}],
        )
        if session is None:
            self._raise_conflict(active, user_id)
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
        # The runner needs the mode/order/timer decisions the session was
        # started with, not only the question snapshots.
        session["config"] = __import__("json").loads(session.get("config_json") or "{}")
        session.pop("config_json", None)
        session["questions"] = self.questions.list_for_snapshot(snapshot, user_id, session_id=session.get("id"))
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

    # P4 I3: the subjective family includes fill-in blanks.
    _SUBJECTIVE_TYPES = {"FILL", "ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}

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

    def complete_session(self, user_id: str, session_id: str) -> dict:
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
        if session["mode"] == "EXAM":
            from backend.app.domain.exams.grading import grade_report
            total_score = grade_report(attempts, blueprint)
        else:
            total_score = round(sum(float(value.get("score_ratio") or 0) for value in attempts), 2)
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
                "correctness": item["correctness"],
                "mastery_status": item["mastery_status"],
                "explanation": item["explanation"],
            }
            for item in attempts
        }
        snapshot = __import__("json").loads(session.get("questions_json") or "[]")
        questions_in_session = self.questions.list_for_snapshot(snapshot, user_id, session_id=session.get("id")) if hasattr(self.questions, "list_for_snapshot") else []
        # A completed practice report is the place a learner reviews what they
        # answered; it needs at least the stem, type and standard answer for each
        # question, not only the answered ones. Exam reports already expose this,
        # and history replay must not depend on the current bank version.
        report_questions = {
            question["id"]: {
                "stem": question.get("stem"),
                "type": question.get("type"),
                "answer": question.get("answer"),
                "explanation": question.get("explanation"),
            }
            for question in questions_in_session
        }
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
                    "correctness": "UNANSWERED",
                    "mastery_status": "UNSEEN",
                    "explanation": question.get("explanation"),
                }
        if questions_in_session:
            objective_total = sum(1 for q in questions_in_session if str(q.get("type", "SINGLE")).upper() not in self._SUBJECTIVE_TYPES)
        else:
            subjective_attempts = sum(1 for a in attempts if str(a.get("type", "SINGLE")).upper() in self._SUBJECTIVE_TYPES)
            objective_total = max(0, int(session.get("total_questions", 0)) - subjective_attempts)

        accuracy = round(correct_count / max(1, objective_total) * 100, 2) if objective_total > 0 else 0.0
        report = {
            "session_id": session_id,
            "bank_id": session["bank_id"],
            "bank_ids": __import__("json").loads(session.get("config_json") or "{}").get("bank_ids") or [session["bank_id"]],
            "mode": session["mode"],
            "bank_name": (self.banks.get_for_user(session["bank_id"], user_id) or {}).get("name") if self.banks else None,
            "config": __import__("json").loads(session.get("config_json") or "{}"),
            "created_at": session.get("created_at"),
            "updated_at": session.get("updated_at"),
            "exam_profile_id": session.get("exam_profile_id"),
            "blueprint_id": session.get("blueprint_id"),
            "is_completed": True,
            "total_questions": session["total_questions"],
            "objective_total": objective_total,
            "answered_count": len(attempts),
            "correct_count": correct_count,
            "partial_count": partial_count,
            "incorrect_count": incorrect_count,
            "unanswered_count": unanswered_count,
            "score": total_score,
            "accuracy": accuracy,
            "time_spent": int(session.get("time_spent") or 0),
            "scope": _report_scope(__import__("json").loads(session.get("config_json") or "{}")),
            "type_stats": type_stats,
            "tag_stats": tag_stats,
            "answers": answers,
            "question_snapshots": report_questions,
        }
        self.practices.save_result(user_id, session_id, report)
        if was_active:
            self._schedule_exam_reviews(user_id, session, attempts)
        return report
