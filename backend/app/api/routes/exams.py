from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.dependencies import current_user
from backend.app.application.practice_service import (
    EmptyScopeError,
    ExamInactiveExpiredError,
    ExamTimeExpiredError,
    PaperChangedError,
    SessionConflictError,
)

router = APIRouter(prefix="/exams", tags=["exams"])


class ProfilePayload(BaseModel):
    name: str = Field(min_length=1)
    description: str = ""


class BlueprintPayload(BaseModel):
    blueprint: Dict[str, Any] = Field(default_factory=dict)


class ExamSessionPayload(BaseModel):
    bank_id: str
    total_questions: int = 0
    time_limit: int = 0
    profile_id: str | None = None
    config: dict | None = None
    record_mistakes: bool | None = None
    # A mock exam is either timed with a positive limit, or explicitly untimed
    # (BR-311). ``preview_fingerprint`` binds the start to the paper the learner
    # confirmed; a changed bank/blueprint is refused instead of silently
    # substituting a different paper (F02).
    untimed: bool = False
    grace_seconds: int = 60
    preview_fingerprint: str | None = None


class ExamPreviewPayload(BaseModel):
    bank_id: str
    total_questions: int = 0
    profile_id: str | None = None
    config: dict | None = None


class ExamCompletePayload(BaseModel):
    # Answers that exist only in the browser's local queue. The report discloses
    # the count so a local-only answer is never mistaken for a server-held one;
    # it never changes scoring. Same contract as the practice route.
    local_unsynced_count: int = 0


@router.get("/profiles")
def list_profiles(request: Request, user=Depends(current_user)):
    return request.app.state.services.exams.list_profiles(user["id"])


@router.get("/profiles/{profile_id}")
def get_profile(profile_id: str, request: Request, user=Depends(current_user)):
    profile = request.app.state.services.exams.get_profile(profile_id, user["id"])
    if not profile:
        raise HTTPException(status_code=404, detail="exam profile not found")
    return profile


@router.get("/profiles/{profile_id}/blueprint")
def get_blueprint(profile_id: str, request: Request, user=Depends(current_user)):
    blueprint = request.app.state.services.exams.latest_blueprint(user["id"], profile_id)
    if not blueprint:
        raise HTTPException(status_code=404, detail="exam blueprint not found")
    return blueprint


@router.post("/profiles", status_code=201)
def create_profile(payload: ProfilePayload, request: Request, user=Depends(current_user)):
    return request.app.state.services.exams.create_profile(user["id"], payload.name, payload.description)


@router.post("/profiles/{profile_id}/blueprint", status_code=201)
def save_blueprint(profile_id: str, payload: BlueprintPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.exams.save_blueprint(user["id"], profile_id, payload.blueprint)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/sessions/preview")
def preview_exam(payload: ExamPreviewPayload, request: Request, user=Depends(current_user)):
    """The exact paper a confirmation would start (F02/BR-310).

    Returns the pinned blueprint version, every section's requested/matched/
    fallback counts, the fallback reasons and the real full scores. A candidate
    shortfall is disclosed here rather than becoming a silent shorter paper.
    """
    try:
        blueprint_id = None
        if payload.profile_id:
            blueprint = request.app.state.services.exams.latest_blueprint(user["id"], payload.profile_id)
            if not blueprint:
                raise LookupError("exam blueprint not found")
            blueprint_id = blueprint["id"]
        return request.app.state.services.practice.preview_session(
            user["id"], payload.bank_id, "EXAM", payload.total_questions,
            config=payload.config, blueprint_id=blueprint_id,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except EmptyScopeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/sessions", status_code=201)
def start_exam(payload: ExamSessionPayload, request: Request, user=Depends(current_user)):
    try:
        blueprint_id = None
        if payload.profile_id:
            blueprint = request.app.state.services.exams.latest_blueprint(user["id"], payload.profile_id)
            if not blueprint:
                raise LookupError("exam blueprint not found")
            blueprint_id = blueprint["id"]
        return request.app.state.services.practice.start_session(
            user["id"], payload.bank_id, "EXAM", payload.total_questions, payload.time_limit,
            payload.profile_id, blueprint_id,
            config=payload.config,
            record_mistakes=payload.record_mistakes,
            untimed=payload.untimed,
            expected_fingerprint=payload.preview_fingerprint,
            grace_seconds=payload.grace_seconds,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PaperChangedError as exc:
        raise HTTPException(
            status_code=409,
            detail={"code": exc.code, "preview": exc.preview},
        ) from exc
    except SessionConflictError as exc:
        # CR-14: the exam entry runs the same gate as practice. Only an active
        # EXAM conflicts; a running practice session must not block a mock exam.
        raise HTTPException(status_code=409, detail={"code": exc.code, "sessions": exc.sessions}) from exc
    except (ExamTimeExpiredError, ExamInactiveExpiredError) as exc:
        raise HTTPException(status_code=409, detail={"code": exc.code, "detail": str(exc)}) from exc
    except EmptyScopeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ValueError as exc:
        # Blueprint shortage or a scope that matches nothing is a request the
        # server understood but cannot satisfy; no session was created.
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/sessions/{session_id}/complete")
def complete_exam(session_id: str, request: Request, payload: ExamCompletePayload | None = None, user=Depends(current_user)):
    """Manual submit. The terminal entry is shared with the server sweep."""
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
