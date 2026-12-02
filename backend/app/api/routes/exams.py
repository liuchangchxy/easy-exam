from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.dependencies import current_user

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


class CompleteExamPayload(BaseModel):
    finish_reason: str | None = None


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
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/history")
def exam_history(
    range: str = "all",
    via: str | None = None,
    request: Request = None,
    user=Depends(current_user),
):
    """Completed mock exams for the signed-in user.

    ``range`` accepts ``7d`` / ``30d`` / ``90d`` / ``all``. ``via`` narrows to
    ``manual`` or ``timeout`` submissions.
    """
    days_map = {"7d": 7, "30d": 30, "90d": 90}
    if range not in {*days_map, "all"}:
        raise HTTPException(status_code=400, detail="range must be 7d, 30d, 90d or all")
    if via is not None and via not in {"manual", "timeout"}:
        raise HTTPException(status_code=400, detail="via must be manual or timeout")
    return request.app.state.services.exams.list_history(user["id"], days_map.get(range), via)


@router.post("/sessions/{session_id}/complete")
def complete_exam(
    session_id: str,
    payload: CompleteExamPayload | None = None,
    request: Request = None,
    user=Depends(current_user),
):
    try:
        return request.app.state.services.practice.complete_session(
            user["id"], session_id, payload.finish_reason if payload else None
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
