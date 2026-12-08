from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from backend.app.dependencies import current_user
from backend.app.application.practice_service import EmptyScopeError, SessionConflictError

router = APIRouter(prefix="/practice", tags=["practice"])


class StartSessionPayload(BaseModel):
    bank_id: str
    bank_ids: list[str] | None = None
    mode: str = "PRACTICE"
    total_questions: int = 0
    time_limit: int = 0
    question_ids: list[str] | None = None
    config: dict | None = None
    record_mistakes: bool | None = None


class AttemptPayload(BaseModel):
    question_id: str
    user_answer: Any
    mistake_cause: str | None = None
    fsrs_rating: int | None = None
    # Optional client-generated idempotency key for offline queues: a retry with
    # the same key (even after a changed payload) must map to the first attempt.
    client_attempt_id: str | None = None
    # Client evidence for the grace window: when this answer was produced. It
    # decides whether a sync arriving after the deadline belongs to the
    # answering window; it is never presented as trusted server time.
    answered_at: str | None = None


class DraftPayload(BaseModel):
    current_index: int | None = None
    answers: dict | None = None
    flags: list[str] | None = None
    time_spent: int | None = None
    base_answers: dict | None = None
    answer_times: dict | None = None


class CompletePayload(BaseModel):
    # How many answers exist only in the client's local queue. The report
    # discloses this so a local-only answer is never mistaken for a server-held
    # one; it never changes scoring.
    local_unsynced_count: int = 0


class FlagPayload(BaseModel):
    question_id: str


@router.get("/sessions/history")
def list_history(mode: str | None = None, limit: int = 20, request: Request = None, user=Depends(current_user)):
    """Finished sessions and the report each one stored at completion."""
    return request.app.state.services.practice.list_history(user["id"], mode, limit)


@router.get("/sessions/active")
def list_active_sessions(request: Request, mode: str | None = None, user=Depends(current_user)):
    return request.app.state.services.practice.list_active_sessions(user["id"], mode)


class PreviewSessionPayload(BaseModel):
    bank_id: str
    bank_ids: list[str] | None = None
    mode: str = "PRACTICE"
    total_questions: int = 0
    question_ids: list[str] | None = None
    config: dict | None = None


@router.post("/sessions/preview")
def preview_session(payload: PreviewSessionPayload, request: Request, user=Depends(current_user)):
    """The real size of the paper a start would create (P4 §11.2).

    The configurator must show the number the server will actually pick, so it
    asks here instead of counting the bank itself. Preview never creates a
    session; an empty result is a fact (0), not an error.
    """
    try:
        return request.app.state.services.practice.preview_session(
            user["id"], payload.bank_id, payload.mode, payload.total_questions,
            question_ids=payload.question_ids,
            config=payload.config,
            bank_ids=payload.bank_ids,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/sessions", status_code=201)
def start_session(payload: StartSessionPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.start_session(
            user["id"], payload.bank_id, payload.mode, payload.total_questions, payload.time_limit,
            question_ids=payload.question_ids,
            config=payload.config,
            record_mistakes=payload.record_mistakes,
            bank_ids=payload.bank_ids,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except EmptyScopeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SessionConflictError as exc:
        raise HTTPException(status_code=409, detail={"code": exc.code, "sessions": exc.sessions}) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/attempts", status_code=201)
def submit_attempt(session_id: str, payload: AttemptPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.submit_attempt(
            user["id"], session_id, payload.question_id, payload.user_answer,
            fsrs_rating=payload.fsrs_rating, mistake_cause=payload.mistake_cause,
            client_attempt_id=payload.client_attempt_id,
            answered_at=payload.answered_at,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/sessions/{session_id}")
def get_session(session_id: str, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.get_session(user["id"], session_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/sessions/{session_id}/questions")
def get_session_questions(session_id: str, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.get_session(user["id"], session_id)["questions"]
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/answer", status_code=201)
def submit_answer_alias(session_id: str, payload: AttemptPayload, request: Request, user=Depends(current_user)):
    return submit_attempt(session_id, payload, request, user)


@router.post("/sessions/{session_id}/sync")
def sync_draft(session_id: str, payload: DraftPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.sync_draft(user["id"], session_id, payload.model_dump())
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/toggle-flag")
def toggle_flag(session_id: str, payload: FlagPayload, request: Request, user=Depends(current_user)):
    try:
        return {"flags": request.app.state.services.practice.toggle_flag(user["id"], session_id, payload.question_id)}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/complete")
def complete_session(session_id: str, request: Request, payload: CompletePayload | None = None, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.complete_session(
            user["id"], session_id,
            submitted_via="manual",
            local_unsynced_count=(payload.local_unsynced_count if payload else 0),
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/abandon")
def abandon_session(session_id: str, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.practice.abandon_session(user["id"], session_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.post("/sessions/abandon-all")
def abandon_all_sessions(request: Request, user=Depends(current_user)):
    return request.app.state.services.practice.abandon_all_sessions(user["id"])
