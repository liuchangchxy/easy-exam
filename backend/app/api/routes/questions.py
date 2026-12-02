from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.dependencies import current_user
from backend.app.infrastructure.db.repositories.question_repository import VersionConflictError

router = APIRouter(prefix="/questions", tags=["questions"])


class QuestionUpdate(BaseModel):
    stem: str = Field(min_length=1)
    type: str = "SINGLE"
    options: List[Dict[str, Any]] = []
    answer: str = ""
    explanation: str = ""
    difficulty: int = 3
    tags: List[str] = []
    base_version_number: int | None = None
    chapter_id: str | None = None
    regrade_history: bool = False
    apply_fsrs: bool = True
    allow_stale_branch: bool = True
    reject_stale: bool = False


class RegradePayload(BaseModel):
    apply_fsrs: bool = True


class ResolveConflictPayload(BaseModel):
    adopt_version_number: int


@router.put("/{question_id}")
def update_question(question_id: str, payload: QuestionUpdate, request: Request, user=Depends(current_user)):
    try:
        from backend.app.domain.content.validators import validate_question_invariants
        norm_type, norm_ans, norm_opts = validate_question_invariants(
            payload.type, payload.stem, payload.options, payload.answer
        )
        update_data = payload.model_dump()
        update_data["type"] = norm_type
        update_data["answer"] = norm_ans
        update_data["options"] = norm_opts
        if "chapter_id" not in payload.model_fields_set:
            update_data.pop("chapter_id", None)
        return request.app.state.services.questions.create_next_version(user["id"], question_id, update_data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except VersionConflictError as exc:
        raise HTTPException(status_code=409, detail=exc.to_dict()) from exc


@router.post("/{question_id}/regrade")
def regrade_question(question_id: str, payload: RegradePayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.questions.regrade_question_history(user["id"], question_id, apply_fsrs=payload.apply_fsrs)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{question_id}/versions")
def list_versions(question_id: str, request: Request, user=Depends(current_user)):
    return request.app.state.services.questions.list_versions(question_id, user["id"])


@router.delete("/{question_id}/versions/{version_id}")
def delete_version(question_id: str, version_id: str, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.questions.delete_version(user["id"], question_id, version_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{question_id}/conflict")
def get_conflict(question_id: str, request: Request, user=Depends(current_user)):
    try:
        conflict = request.app.state.services.questions.get_active_conflict(question_id, user["id"])
        return {"has_conflict": conflict is not None, "conflict": conflict}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/{question_id}/resolve-conflict")
def resolve_conflict(question_id: str, payload: ResolveConflictPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.questions.resolve_conflict(user["id"], question_id, payload.adopt_version_number)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/search")
def search_questions(q: str = "", limit: int = 20, request: Request = None, user=Depends(current_user)):
    return request.app.state.services.questions.search_for_user(user["id"], q, limit)


@router.get("/{question_id}")
def get_question(question_id: str, request: Request, user=Depends(current_user)):
    q = request.app.state.services.questions.get_for_user(question_id, user["id"])
    if not q:
        raise HTTPException(status_code=404, detail="question not found")
    return q
