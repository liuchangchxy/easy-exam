from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.dependencies import current_user

router = APIRouter(prefix="/users", tags=["users"])


class PreferencesPayload(BaseModel):
    daily_minutes: int = Field(ge=5, le=600)
    daily_new_limit: int = Field(ge=0, le=500)


@router.get("/search")
def search_users(q: str = "", request: Request = None, user=Depends(current_user)):
    """Prefix search used by the add-bank-member combobox."""
    return request.app.state.services.users.search(q, exclude_user_id=user["id"], limit=10)


@router.get("/preferences")
def get_preferences(request: Request, user=Depends(current_user)):
    """Per-user daily recommendation budget.

    These values only shape the Today recommendation. They never cap free
    practice or the complete due-review list.
    """
    return request.app.state.services.users.get_preferences(user["id"])


@router.put("/preferences")
def update_preferences(payload: PreferencesPayload, request: Request, user=Depends(current_user)):
    try:
        return request.app.state.services.users.update_preferences(
            user["id"], payload.daily_minutes, payload.daily_new_limit
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
