import json
from datetime import datetime, timedelta, timezone

from backend.app.domain.exams import timing as exam_timing
from backend.app.domain.learning import preset as preset_rules
from backend.app.domain.learning import scope as scope_rules
from backend.app.domain.learning.scoring import score_answer


EXAM_TIME_EXPIRED = "EXAM_TIME_EXPIRED"
EXAM_INACTIVE_EXPIRED = "EXAM_INACTIVE_EXPIRED"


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


class ExamInactiveExpiredError(ValueError):
    """An untimed exam expired after the long-inactivity window (BR-311)."""

    code = EXAM_INACTIVE_EXPIRED

    def __init__(self, message: str | None = None):
        super().__init__(message or f"不限时模考已因长期无活动失效，请主动交卷或放弃 [{EXAM_INACTIVE_EXPIRED}]")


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


class PaperChangedError(ValueError):
    """The confirmed paper no longer matches what the server would assemble.

    The configurator's confirmation is a contract. If the bank, blueprint or
    scope changed between preview and start, the learner must confirm again
    instead of receiving a silently different paper (F02).
    """

    code = "PAPER_CHANGED"

    def __init__(self, preview: dict | None = None):
        self.preview = preview
        super().__init__("试卷内容已变化，请重新确认")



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

        # Scope is a real restriction and is applied BEFORE assembly: a
        # blueprint must resolve inside the learner's chosen scope, never
        # silently drop a section that the scope excluded (I1 / BR-310).
        requested_scope = scope_rules.normalize_scope(config)
        candidate_questions = self._apply_scope(candidate_questions, requested_banks, user_id, requested_scope)

        if question_ids is not None:
            allowed_map = {q["id"]: q for q in candidate_questions}
            questions = [allowed_map[qid] for qid in question_ids if qid in allowed_map]
        else:
            questions = candidate_questions

        assembly = None
        blueprint_snapshot = None
        if blueprint_id and self.exams:
            saved_bp = self.exams.get_blueprint(user_id, blueprint_id)
            if saved_bp and saved_bp.get("blueprint"):
                from backend.app.domain.exams.blueprint import assemble_by_blueprint
                blueprint_snapshot = saved_bp
                assembly = assemble_by_blueprint(questions, saved_bp["blueprint"], total_questions)
                selected = assembly["selected"]
            else:
                selected = questions[:total_questions] if total_questions > 0 else questions
        else:
            selected = questions[:total_questions] if total_questions > 0 else questions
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
            "assembly": assembly,
            "blueprint_snapshot": blueprint_snapshot,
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
        blueprint_id: str | None = None,
    ) -> dict:
        """Report the real paper a start would create.

        The configurator must not compute this itself: a bank-wide count would
        promise a review preset more questions than its candidate set holds, and
        a blueprint's sections must resolve inside the requested scope. Preview
        and start share ``_plan_session``, so the confirmed paper and the created
        paper cannot drift. Preview never creates a session.
        """
        plan = self._plan_session(
            user_id, bank_id, mode, total_questions, blueprint_id, question_ids, config, bank_ids,
        )
        requested_scope = plan["requested_scope"]
        assembly = plan.get("assembly") or {}
        selected = plan["selected"]
        objective_types = {"SINGLE", "MULTI", "JUDGE"}
        objective_full = sum(float(q.get("points") or 1) for q in selected if str(q.get("type", "SINGLE")).upper() in objective_types)
        paper_full = sum(float(q.get("points") or 1) for q in selected)
        # F02: the scoring rules are part of what the learner confirms. They are
        # read from the same blueprint snapshot the session will freeze, so the
        # confirmation and the created paper cannot disagree.
        blueprint_row = plan.get("blueprint_snapshot") or {}
        blueprint = blueprint_row.get("blueprint") or {}
        try:
            negative_mark = float(blueprint.get("negative_mark", 0) or 0)
        except (TypeError, ValueError):
            negative_mark = 0.0
        return {
            "mode": str(mode or "PRACTICE").strip().upper(),
            "preset": preset_rules.canonical_preset(mode, config),
            "family": plan["family"],
            "count": plan["candidate_count"],
            "selected_count": len(selected),
            "scope": scope_rules.describe_scope(requested_scope) if scope_rules.has_scope(requested_scope) else {},
            "available": True,
            "blueprint_id": blueprint_row.get("id"),
            "blueprint_version": blueprint_row.get("version_number"),
            "sections": assembly.get("sections") or [],
            "fallback_count": assembly.get("fallback_count", 0),
            "fallback_reasons": assembly.get("fallback_reasons", []),
            "objective_full_score": round(objective_full, 2),
            "paper_full_score": round(paper_full, 2),
            "negative_mark": round(negative_mark, 2),
            "floor_zero": bool(blueprint.get("floor_zero", False)),
            "record_mistakes": self._resolve_recording_policy(
                str(mode or "PRACTICE").strip().upper(), None, blueprint,
            ),
            "question_ids": [item["id"] for item in selected],
            "fingerprint": self._plan_fingerprint(plan),
        }

    @staticmethod
    def _plan_fingerprint(plan: dict) -> str:
        """A stable identity for the paper a confirmation is about."""
        import hashlib
        items = [
            (str(item.get("id")), str(item.get("version_id")), float(item.get("points") or 1),
             int(item.get("section_index", -1)), bool(item.get("fallback")))
            for item in plan["selected"]
        ]
        payload = json.dumps(items, ensure_ascii=False, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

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
        untimed: bool = False,
        expected_fingerprint: str | None = None,
        grace_seconds: int = exam_timing.DEFAULT_GRACE_SECONDS,
    ) -> dict:
        """Start a session.

        ``bank_ids`` lets a scoped review (due/mistakes/killed/plan) span several
        banks in one session. The primary ``bank_id`` remains the session's
        display/report context; every bank in the set is permission-checked.

        A mock exam either has a positive minute limit or is explicitly untimed
        (``untimed=True`` / ``time_limit <= 0``). The server persists the hard
        deadline; the client countdown is only display.
        """
        plan = self._plan_session(
            user_id, bank_id, mode, total_questions, blueprint_id, question_ids, config, bank_ids,
        )
        selected = plan["selected"]
        if not selected:
            self._refuse_empty_paper(plan, question_ids)
        if expected_fingerprint and expected_fingerprint != self._plan_fingerprint(plan):
            raise PaperChangedError(self.preview_session(
                user_id, bank_id, mode, total_questions, question_ids, config, bank_ids, blueprint_id,
            ))

        question_refs = [self._freeze_question_ref(item) for item in selected]

        normalized_mode = str(mode or "PRACTICE").strip().upper()
        timed = False
        deadline_at = None
        if normalized_mode == "EXAM":
            try:
                minutes = int(time_limit or 0)
            except (TypeError, ValueError):
                raise ValueError("模考时长必须为正整数分钟，或显式选择不限时")
            if minutes < 0:
                raise ValueError("模考时长必须为正整数分钟，或显式选择不限时")
            timed = not untimed and minutes > 0
            if timed:
                deadline = datetime.now(timezone.utc) + timedelta(minutes=minutes)
                deadline_at = deadline.isoformat()
        else:
            grace_seconds = exam_timing.DEFAULT_GRACE_SECONDS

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
        blueprint_row = plan.get("blueprint_snapshot") or {}
        policy = self._resolve_recording_policy(normalized_mode, record_mistakes, blueprint_row.get("blueprint"))
        session_config["record_mistakes"] = policy
        if normalized_mode == "EXAM":
            session_config["time_limit_mode"] = "timed" if timed else "untimed"
            session_config["grace_seconds"] = int(grace_seconds)
        if blueprint_row:
            # F02: scoring rules and the assembled blueprint are frozen with the
            # session, so later blueprint edits (which create a new version row)
            # cannot change this paper.
            session_config["blueprint"] = blueprint_row.get("blueprint") or {}
            session_config["blueprint_version"] = blueprint_row.get("version_number")

        # CR-14 / I12: every creation entry (practice, review queue, exam) goes
        # through the same atomic gate. The conflict is decided inside the write
        # transaction, so two concurrent starts cannot both succeed.
        session, active = self.practices.create_session_unless_conflict(
            user_id, bank_id, normalized_mode, len(selected), time_limit, exam_profile_id, blueprint_id, question_refs,
            config=session_config,
            deadline_at=deadline_at,
            grace_seconds=grace_seconds,
        )
        if session is None:
            self._raise_conflict(active, user_id)
        return session

    @staticmethod
    def _resolve_recording_policy(mode: str, explicit: bool | None, blueprint: dict | None) -> bool:
        if isinstance(explicit, bool):
            return explicit
        if mode == "EXAM" and isinstance(blueprint, dict) and "record_mistakes" in blueprint:
            value = blueprint.get("record_mistakes")
            if isinstance(value, bool):
                return value
            # A present but uninterpretable opt-out fails closed (I5).
            return False
        return True

    @staticmethod
    def _freeze_question_ref(item: dict) -> dict:
        """The paper's immutable snapshot row (F02).

        Content comes from the pinned version; chapter/tags/difficulty are
        copied here because they can be edited without creating a new version.
        """
        return {
            "question_id": item["id"],
            "version_id": item["version_id"],
            # The pinned version number travels with the frozen paper: an editor
            # working from this session must submit the same optimistic-concurrency
            # base it started from, exactly as a live question row would.
            "version_number": item.get("version_number"),
            "bank_id": item.get("bank_id"),
            "type": item.get("type"),
            "stem": item.get("stem"),
            "options": item.get("options") or [],
            "answer": item.get("answer"),
            "explanation": item.get("explanation"),
            "difficulty": item.get("difficulty"),
            "tags": item.get("tags") or [],
            "chapter_id": item.get("chapter_id"),
            "points": float(item.get("points") or 1),
            "section_index": item.get("section_index"),
            "section_name": item.get("section_name"),
            "negative_mark": float(item.get("negative_mark") or 0),
            "floor_zero": bool(item.get("floor_zero")),
            "fallback": bool(item.get("fallback")),
            "fallback_reason": item.get("fallback_reason"),
        }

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
                # The profile/blueprint a finished exam was taken against, so the
                # history view can re-exam the same rules instead of guessing.
                "exam_profile_id": row.get("exam_profile_id"),
                "blueprint_id": row.get("blueprint_id"),
                "status": row.get("status") or "",
                "total_questions": int(row.get("total_questions") or 0),
                "answered_count": int(report.get("answered_count") or 0),
                "correct_count": int(report.get("correct_count") or 0),
                "accuracy": report.get("accuracy"),
                "score": report.get("score"),
                # The two exam measures are read from the stored report verbatim
                # so history never recomputes a historical outcome (BR-312).
                "score_rate": report.get("score_rate"),
                "answered_accuracy": report.get("answered_accuracy"),
                "objective_full_score": report.get("objective_full_score"),
                "submitted_via": report.get("submitted_via"),
                "untimed": report.get("untimed"),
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
        """Whether the exam has stopped accepting new answering activity.

        Timed: past the hard deadline plus the explicit grace window. Untimed:
        past the long-inactivity window (BR-311). ``is_expired`` is derived and
        is not a terminal state: completion and report reads stay allowed.
        """
        return exam_timing.is_expired(session)

    def _exam_in_grace(self, session: dict) -> bool:
        return exam_timing.in_grace(session)

    def _check_exam_timeout(self, session: dict):
        if not exam_timing.is_expired(session):
            return
        if exam_timing.is_timed(session):
            raise ExamTimeExpiredError()
        raise ExamInactiveExpiredError()

    def _check_exam_write(self, session: dict):
        """New answers/edits/flags are refused from the hard deadline onward.

        Grace exists only to sync answers that were produced before the
        deadline; it is never a second answering window.
        """
        if exam_timing.is_expired(session):
            if exam_timing.is_timed(session):
                raise ExamTimeExpiredError()
            raise ExamInactiveExpiredError()
        if exam_timing.in_grace(session):
            raise ExamTimeExpiredError("已到交卷时间，答案已停止收录")

    def _guard_write_phase(self, session: dict):
        """The in-transaction guard used by the repository.

        Passed to ``save_attempt``/``update_draft``/``toggle_flag`` so the
        deadline is judged against the locked row rather than an earlier read.
        """
        self._check_exam_timeout(session)

    def _flag_guard(self, session: dict):
        self._check_exam_write(session)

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
        answered_at: str | None = None,
    ):
        if client_attempt_id is not None:
            if not isinstance(client_attempt_id, str) or not client_attempt_id.strip() or len(client_attempt_id.strip()) > 200:
                raise ValueError("client_attempt_id must be a non-empty string of at most 200 characters")
        session = self.practices.get_session(session_id, user_id)
        if not session:
            raise LookupError("practice session not found")
        if session.get("is_completed") or (session.get("status") or "active") != "active":
            raise ValueError("session already completed")
        self._check_exam_timeout(session)
        if exam_timing.in_grace(session) and not self._answer_in_grace_window(
            session, question_id, user_answer, answered_at,
        ):
            raise ExamTimeExpiredError("已到交卷时间，只接收截止前产生的答案")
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
            guard=self._guard_write_phase,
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
        # BR-311: a timed exam is collected by the server when the grace window
        # ends, whether or not a page is open. Reading the session is a lazy
        # sweep entry; it shares the exact same terminal path as the sweep.
        if self._should_auto_collect(session):
            try:
                self.complete_session(user_id, session_id, submitted_via="auto_deadline", automatic=True)
            except (ValueError, LookupError):
                pass
            session = self.practices.get_session(session_id, user_id) or session
        session["answers"] = __import__("json").loads(session.get("answers_json") or "{}")
        session["flags"] = __import__("json").loads(session.get("flags_json") or "[]")
        session["is_completed"] = bool(session.get("is_completed"))
        session["status"] = session.get("status") or ("completed" if session["is_completed"] else "active")
        # Additive contract: an unfinished exam whose deadline has passed cannot
        # accept more answers. The client should stop retrying and complete the
        # session with the server-held answers; local unsent answers stay local.
        session["is_expired"] = self._exam_expired(session)
        session["in_grace"] = self._exam_in_grace(session)
        session["untimed"] = bool(session.get("mode") == "EXAM" and not exam_timing.is_timed(session))
        session["deadline_at"] = session.get("deadline_at")
        session["grace_seconds"] = int(session.get("grace_seconds") or exam_timing.DEFAULT_GRACE_SECONDS)
        session["remaining_seconds"] = exam_timing.remaining_seconds(session)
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
        session["questions"] = self._snapshot_questions(snapshot, user_id, session.get("id"))
        session["question_ids"] = [q["id"] for q in session["questions"]]
        if session["mode"] == "EXAM" and not session["is_completed"]:
            for question in session["questions"]:
                question.pop("answer", None)
                question.pop("explanation", None)
            session["answers"] = {
                question_id: (
                    {key: value for key, value in answer.items() if key in {"answer", "user_answer", "answered_at"}}
                    if isinstance(answer, dict)
                    else answer
                )
                for question_id, answer in session["answers"].items()
            }
        return session

    def _snapshot_questions(self, snapshot: list[dict], user_id: str, session_id: str | None) -> list[dict]:
        """Frozen paper rows, with a legacy fallback for pre-F02 snapshots."""
        if snapshot and all(isinstance(ref, dict) and "stem" in ref for ref in snapshot):
            return [
                {
                    "id": ref["question_id"],
                    "question_id": ref["question_id"],
                    "version_id": ref.get("version_id"),
                    "version_number": ref.get("version_number"),
                    "bank_id": ref.get("bank_id"),
                    "type": ref.get("type") or "SINGLE",
                    "stem": ref.get("stem") or "",
                    "options": ref.get("options") or [],
                    "answer": ref.get("answer"),
                    "explanation": ref.get("explanation"),
                    "difficulty": ref.get("difficulty"),
                    "tags": ref.get("tags") or [],
                    "chapter_id": ref.get("chapter_id"),
                    "points": ref.get("points", 1),
                    "section_index": ref.get("section_index"),
                    "section_name": ref.get("section_name"),
                    "negative_mark": ref.get("negative_mark", 0),
                    "floor_zero": bool(ref.get("floor_zero")),
                    "fallback": bool(ref.get("fallback")),
                }
                for ref in snapshot
            ]
        return self.questions.list_for_snapshot(snapshot, user_id, session_id=session_id)

    def _should_auto_collect(self, session: dict) -> bool:
        return bool(
            session.get("mode") == "EXAM"
            and not session.get("is_completed")
            and (session.get("status") or "active") == "active"
            and exam_timing.is_timed(session)
            and exam_timing.is_expired(session)
        )

    def _answer_in_grace_window(self, session, question_id, value, answered_at=None, answer_times=None) -> bool:
        existing = json.loads(session.get("answers_json") or "{}").get(question_id)
        return exam_timing.answer_is_in_window(
            {"answer": value, "answered_at": answered_at},
            session=session,
            existing_value=existing,
            answer_times=answer_times,
            question_id=question_id,
        )

    def sync_draft(self, user_id: str, session_id: str, payload: dict) -> dict:
        sess = self.practices.get_session(session_id, user_id)
        if sess:
            self._check_exam_timeout(sess)
        answer_times = payload.get("answer_times") if isinstance(payload.get("answer_times"), dict) else None
        rejected = {"count": 0}

        def _filter_answers(session_row, existing_answers, incoming_answers):
            """Grace only accepts answers produced before the deadline."""
            if not exam_timing.in_grace(session_row):
                return incoming_answers
            allowed = {}
            for question_id, value in incoming_answers.items():
                if exam_timing.answer_is_in_window(
                    value,
                    session=session_row,
                    existing_value=existing_answers.get(question_id),
                    answer_times=answer_times,
                    question_id=question_id,
                ):
                    allowed[question_id] = value
                else:
                    rejected["count"] += 1
            return allowed

        updated = self.practices.update_draft(
            user_id, session_id, payload.get("current_index"), payload.get("answers"),
            payload.get("flags"), payload.get("time_spent"), payload.get("base_answers"),
            guard=self._guard_write_phase,
            answer_filter=_filter_answers,
            flags_guard=self._flag_guard,
        )
        if not updated:
            raise LookupError("practice session not found")
        session = self.get_session(user_id, session_id)
        session["has_conflict"] = updated.get("has_conflict", False)
        session["conflicts"] = updated.get("conflicts", [])
        if rejected["count"]:
            session["rejected_late_answers"] = rejected["count"]
        return session

    def toggle_flag(self, user_id: str, session_id: str, question_id: str) -> list[str]:
        sess = self.practices.get_session(session_id, user_id)
        if sess:
            self._flag_guard(sess)
        flags = self.practices.toggle_flag(user_id, session_id, question_id, guard=self._flag_guard)
        if flags is None:
            raise LookupError("practice session not found")
        return flags

    # P4 I3: the subjective family includes fill-in blanks.
    _SUBJECTIVE_TYPES = {"FILL", "ESSAY", "SHORT_ANSWER", "SUBJECTIVE"}

    def complete_session(self, user_id: str, session_id: str, submitted_via: str = "manual", automatic: bool = False, local_unsynced_count: int = 0) -> dict:
        """Finalise a session through the single terminal entry.

        Manual submit, the deadline sweep, lazy collection on read and a lost
        response retry all arrive here. The repository holds one transaction for
        the state guard, final-answer attempts, learning settlement, report and
        terminal update; this method only assembles the report from the paper's
        frozen snapshot and its final answers.
        """
        raw_session = self.practices.get_session(session_id, user_id)
        if not raw_session:
            raise LookupError("practice session not found")

        # A completed session keeps its original outcome verbatim. Re-scoring it
        # would let later question edits (or a lost response retry) change a
        # historical report.
        if raw_session.get("is_completed") and raw_session.get("report") is not None:
            return raw_session["report"]
        if (raw_session.get("status") or "active").lower() == "abandoned":
            raise ValueError("session is abandoned and cannot be completed")

        mode = str(raw_session.get("mode") or "PRACTICE").upper()
        snapshot = json.loads(raw_session.get("questions_json") or "[]")
        paper = self._snapshot_questions(snapshot, user_id, raw_session.get("id"))
        answers_map = json.loads(raw_session.get("answers_json") or "{}")
        config = json.loads(raw_session.get("config_json") or "{}")

        # F03: the final answer is the one in the session's answers_json (the
        # draft, also written by every single-answer submission). An existing
        # Attempt never suppresses a later answer change; older attempts remain
        # immutable history but do not decide this paper.
        scored_rows = []
        final_answers = []
        for question in paper:
            question_id = question["id"]
            value = answers_map.get(question_id)
            user_answer = value.get("user_answer", value.get("answer")) if isinstance(value, dict) else value
            is_objective = str(question.get("type", "SINGLE")).upper() not in self._SUBJECTIVE_TYPES
            if _has_meaningful_answer(user_answer):
                result = score_answer(question.get("type"), user_answer, question.get("answer"))
            else:
                user_answer = None
                result = {
                    "score_ratio": 0.0,
                    "correctness": "UNANSWERED",
                    "mastery_status": "UNSEEN",
                    "is_objective": is_objective,
                }
            # ``grade_report`` reads the scoring fields off the row itself; the
            # result block is flattened here so the paper row and its score can
            # never disagree.
            row = {
                **question,
                "user_answer": user_answer,
                "result": result,
                "is_objective": is_objective,
                "score_ratio": result["score_ratio"],
                "correctness": result["correctness"],
            }
            scored_rows.append(row)
            if user_answer is not None:
                final_answers.append({
                    "question": question,
                    "user_answer": user_answer,
                    "result": result,
                    "canonical": self.practices.canonical_answer(question.get("type"), user_answer),
                })

        blueprint = config.get("blueprint") or {}
        if mode == "EXAM" and not blueprint and raw_session.get("blueprint_id") and self.exams:
            saved = self.exams.get_blueprint(user_id, raw_session["blueprint_id"])
            blueprint = (saved or {}).get("blueprint") or {}
        from backend.app.domain.exams.grading import grade_report
        grading = grade_report(scored_rows, blueprint)

        objective_rows = [row for row in scored_rows if row["is_objective"]]
        answered_rows = [row for row in scored_rows if row["user_answer"] is not None]
        answered_objective = [row for row in answered_rows if row["is_objective"]]
        answered_subjective = [row for row in answered_rows if not row["is_objective"]]
        objective_total = len(objective_rows)
        correct_count = sum(1 for row in answered_objective if row["result"]["correctness"] == "CORRECT")
        partial_count = sum(1 for row in answered_objective if row["result"]["correctness"] == "PARTIAL")
        incorrect_count = sum(1 for row in answered_objective if row["result"]["correctness"] == "INCORRECT")
        total_questions = len(scored_rows) or int(raw_session.get("total_questions") or 0)
        unanswered_count = max(0, total_questions - len(answered_rows))

        objective_full = float(grading["objective_full_score"])
        score = float(grading["score"])
        score_rate = round(score / objective_full * 100, 2) if objective_full > 0 else 0.0
        answered_accuracy = round(correct_count / len(answered_objective) * 100, 2) if answered_objective else None
        # Legacy `accuracy` keeps its historical meaning for practice; an exam
        # exposes the frozen BR-313.1 score rate here and the answered-only rate
        # as a separate field.
        if mode == "EXAM":
            accuracy = score_rate
        else:
            accuracy = round(correct_count / objective_total * 100, 2) if objective_total > 0 else 0.0

        type_stats: dict = {}
        tag_stats: dict = {}
        chapter_stats: dict = {}
        for row in scored_rows:
            if row["user_answer"] is None:
                continue
            status = str(row["result"]["correctness"]).lower()
            if not row["is_objective"]:
                status = "ungraded"
            bucket = type_stats.setdefault(row.get("type") or "SINGLE", {
                "attempted": 0, "correct": 0, "partial": 0, "incorrect": 0, "ungraded": 0,
            })
            bucket["attempted"] += 1
            if status in bucket:
                bucket[status] += 1
            for tag in row.get("tags") or []:
                tag_bucket = tag_stats.setdefault(tag, {
                    "attempted": 0, "correct": 0, "partial": 0, "incorrect": 0, "ungraded": 0,
                })
                tag_bucket["attempted"] += 1
                if status in tag_bucket:
                    tag_bucket[status] += 1
            chapter_key = row.get("chapter_id") or "UNCATEGORIZED"
            chapter_bucket = chapter_stats.setdefault(chapter_key, {
                "attempted": 0, "correct": 0, "partial": 0, "incorrect": 0, "ungraded": 0,
            })
            chapter_bucket["attempted"] += 1
            if status in chapter_bucket:
                chapter_bucket[status] += 1

        answers = {}
        for row in scored_rows:
            status = str(row["result"]["correctness"])
            if row["user_answer"] is None:
                status = "UNANSWERED"
            elif not row["is_objective"]:
                # BR-313: answered but never auto-graded, never shown as blank.
                status = "UNGRADED"
            answers[row["id"]] = {
                "user_answer": row["user_answer"],
                "correct_answer": row.get("answer"),
                "score_ratio": row["result"]["score_ratio"],
                "correctness": status,
                "mastery_status": row["result"]["mastery_status"],
                "explanation": row.get("explanation"),
                "points": row.get("points", 1),
                "awarded_score": round(float(row["result"]["score_ratio"] or 0) * float(row.get("points") or 1), 2),
                "section_index": row.get("section_index"),
                "section_name": row.get("section_name"),
                "fallback": bool(row.get("fallback")),
            }
        question_snapshots = {
            row["id"]: {
                "stem": row.get("stem"),
                "type": row.get("type"),
                "answer": row.get("answer"),
                "explanation": row.get("explanation"),
                "difficulty": row.get("difficulty"),
                "tags": row.get("tags") or [],
                "chapter_id": row.get("chapter_id"),
                "points": row.get("points", 1),
                "section_index": row.get("section_index"),
                "section_name": row.get("section_name"),
            }
            for row in scored_rows
        }

        now = datetime.now(timezone.utc)
        created = exam_timing.parse_time(raw_session.get("created_at"))
        elapsed_seconds = int((now - created).total_seconds()) if created else None
        deadline = exam_timing.effective_deadline(raw_session)
        record_mistakes = self.practices.record_mistakes_for_session(user_id, raw_session)

        report = {
            "session_id": session_id,
            "bank_id": raw_session["bank_id"],
            "bank_ids": config.get("bank_ids") or [raw_session["bank_id"]],
            "mode": mode,
            "bank_name": (self.banks.get_for_user(raw_session["bank_id"], user_id) or {}).get("name") if self.banks else None,
            "config": config,
            "created_at": raw_session.get("created_at"),
            "updated_at": raw_session.get("updated_at"),
            "exam_profile_id": raw_session.get("exam_profile_id"),
            "blueprint_id": raw_session.get("blueprint_id"),
            "blueprint_version": config.get("blueprint_version"),
            "is_completed": True,
            "total_questions": total_questions,
            "objective_total": objective_total,
            "objective_full_score": grading["objective_full_score"],
            "paper_full_score": grading["paper_full_score"],
            "answered_count": len(answered_rows),
            "answered_objective_count": len(answered_objective),
            "ungraded_subjective_count": len(answered_subjective),
            "correct_count": correct_count,
            "partial_count": partial_count,
            "incorrect_count": incorrect_count,
            "unanswered_count": unanswered_count,
            "score": score,
            "raw_score": grading["raw_score"],
            "deducted": grading["deducted"],
            "negative_mark": grading["negative_mark"],
            "floor_zero": grading["floor_zero"],
            "score_rate": score_rate,
            "answered_accuracy": answered_accuracy,
            "accuracy": accuracy,
            "time_spent": int(raw_session.get("time_spent") or 0),
            "elapsed_seconds": elapsed_seconds,
            "started_at": raw_session.get("created_at"),
            "submitted_at": now.isoformat(),
            "deadline_at": deadline.isoformat() if deadline else raw_session.get("deadline_at"),
            "grace_seconds": int(raw_session.get("grace_seconds") or exam_timing.DEFAULT_GRACE_SECONDS),
            "untimed": bool(mode == "EXAM" and deadline is None),
            "submitted_via": submitted_via,
            "auto_collected": bool(automatic or submitted_via != "manual"),
            "local_unsynced_count": int(local_unsynced_count or 0),
            "record_mistakes": record_mistakes,
            "scope": _report_scope(config),
            "type_stats": type_stats,
            "tag_stats": tag_stats,
            "chapter_stats": chapter_stats,
            "answers": answers,
            "question_snapshots": question_snapshots,
        }
        stored = self.practices.finalize_session(
            user_id,
            session_id,
            report=report,
            final_answers=final_answers,
            submitted_via=submitted_via,
            settle_learning=(mode == "EXAM"),
            record_mistakes=record_mistakes,
        )
        if stored is None:
            raise LookupError("practice session not found")
        return stored

    def sweep_expired_exams(self, now: datetime | None = None) -> dict:
        """Collect every timed exam whose grace window has ended.

        The background loop and app restart both call this. It is also the
        backstop for a client that closed the page. Untimed exams are never
        collected here (BR-311).
        """
        collected, failed = [], []
        for row in self.practices.list_timed_exams_due_for_collection(now):
            try:
                self.complete_session(row["user_id"], row["id"], submitted_via="auto_deadline", automatic=True)
                collected.append(row["id"])
            except Exception as exc:  # one bad row must not stop the sweep
                failed.append({"session_id": row["id"], "error": str(exc)})
        return {"collected": collected, "failed": failed}
