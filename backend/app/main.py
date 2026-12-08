"""Versioned modular-monolith FastAPI entrypoint."""
from pathlib import Path
import asyncio
import contextlib
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.app.api.routes import ai, assets, auth, banks, exams, imports, kills, learning, mistakes, practice, questions, sync, system
from backend.app.api.routes import admin, users as users_route
from backend.app.application.auth_service import AuthService
from backend.app.application.bank_service import BankService
from backend.app.infrastructure.db.connection import migrate
from backend.app.infrastructure.db.repositories.bank_repository import BankRepository
from backend.app.infrastructure.db.repositories.question_repository import QuestionRepository
from backend.app.infrastructure.db.repositories.practice_repository import PracticeRepository
from backend.app.infrastructure.db.repositories.ai_answer_repository import AiAnswerRepository
from backend.app.infrastructure.db.repositories.ai_conversation_repository import AiConversationRepository
from backend.app.infrastructure.db.repositories.exam_repository import ExamRepository
from backend.app.infrastructure.db.repositories.asset_repository import AssetRepository
from backend.app.infrastructure.db.repositories.import_job_repository import ImportJobRepository
from backend.app.infrastructure.db.repositories.user_repository import UserRepository, UserSessionRepository
from backend.app.infrastructure.db.repositories.instance_settings_repository import InstanceSettingsRepository
from backend.app.infrastructure.security.sessions import token_hash


def _exam_sweep_lifespan(services):
    """Collect timed exams whose grace window elapsed (BR-311).

    The sweep is a backstop, not the only path: a session read collects lazily
    through the same ``complete_session`` entry, so an app restart, a closed
    browser tab and a live server all converge on one terminal mechanism.
    """

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async def sweep_loop():
            while True:
                try:
                    await asyncio.to_thread(services.practice.sweep_expired_exams)
                except Exception:
                    # A collection failure must never take the API down; the
                    # next tick retries and the session stays active meanwhile.
                    pass
                await asyncio.sleep(30)

        task = asyncio.create_task(sweep_loop())
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    return lifespan


def create_app(db_path: str | None = None, dist_dir: str | Path | None = None) -> FastAPI:
    resolved = db_path or os.environ.get("DB_PATH") or str(Path(os.environ.get("DATA_DIR", "data")) / "easyexam-v1.db")
    migrate(resolved)
    users = UserRepository(resolved)
    # Bootstrap exactly one instance admin when none exists (idempotent).
    users.bootstrap_admin(os.environ.get("EASYEXAM_ADMIN_USERNAME"))
    user_sessions = UserSessionRepository(resolved)
    instance_settings = InstanceSettingsRepository(resolved)
    bank_repo = BankRepository(resolved)
    question_repo = QuestionRepository(resolved)
    practices = PracticeRepository(resolved)
    ai_answers = AiAnswerRepository(resolved)
    ai_conversations = AiConversationRepository(resolved)
    exams_repo = ExamRepository(resolved)
    assets_repo = AssetRepository(resolved)
    import_jobs = ImportJobRepository(resolved)
    from backend.app.infrastructure.db.repositories.ai_draft_repository import AiDraftRepository
    ai_drafts = AiDraftRepository(resolved)
    from backend.app.infrastructure.db.repositories.ai_config_repository import AiConfigRepository
    ai_configs = AiConfigRepository(resolved)
    from backend.app.infrastructure.ai.web_search import OpenWebSearchAdapter
    web_search = OpenWebSearchAdapter(os.environ.get("OPEN_WEBSEARCH_URL"))
    services = type("Services", (), {})()
    services.users = users
    services.user_sessions = user_sessions
    services.instance_settings = instance_settings
    services.banks = bank_repo
    services.questions = question_repo
    services.auth = AuthService(users, user_sessions, instance_settings)
    services.bank_service = BankService(bank_repo, question_repo)
    from backend.app.application.practice_service import PracticeService
    services.practice = PracticeService(practices, question_repo, bank_repo, exams_repo)
    from backend.app.application.ai_tutor_service import AiTutorService
    services.ai = AiTutorService(
        ai_answers,
        question_repo,
        conversations=ai_conversations,
        web_search=web_search,
        assets=assets_repo,
        drafts=ai_drafts,
        ai_configs=ai_configs,
    )
    services.ai_conversations = ai_conversations
    services.ai_drafts = ai_drafts
    services.ai_configs = ai_configs
    from backend.app.infrastructure.db.repositories.import_draft_repository import ImportDraftRepository
    import_drafts = ImportDraftRepository(resolved)
    services.import_jobs = import_jobs
    services.import_drafts = import_drafts
    from backend.app.application.import_service import ImportService
    services.importer = ImportService(bank_repo, question_repo, import_jobs, import_drafts)
    from backend.app.application.learning_service import LearningService
    services.learning = LearningService(practices)
    services.exams = exams_repo
    from backend.app.application.asset_service import AssetService
    services.assets = AssetService(assets_repo)
    services.token_hash = token_hash

    app = FastAPI(title="EasyExam API", version="1.0.0", lifespan=_exam_sweep_lifespan(services))
    app.state.services = services

    @app.exception_handler(HTTPException)
    async def localized_http_error(request: Request, exc: HTTPException):
        detail_text = str(exc.detail) if isinstance(exc.detail, str) else ""
        code = f"HTTP_{exc.status_code}"
        params = {}
        if isinstance(exc.detail, dict) and exc.detail.get("code"):
            # A route may carry its own stable error code and structured
            # parameters (session conflict, for example). The envelope stays
            # uniform; only the code and params come from the route.
            code = str(exc.detail["code"])
            params = {key: value for key, value in exc.detail.items() if key != "code"}
        elif request.url.path == "/api/v1/auth/login" and exc.status_code == 401:
            code = "AUTH_INVALID_CREDENTIALS"
        elif request.url.path == "/api/v1/auth/register" and exc.status_code == 409:
            code = "AUTH_ACCOUNT_EXISTS"
        elif exc.status_code == 503 and detail_text == "AI 未配置或暂不可用":
            code = "AI_NOT_CONFIGURED"
        elif exc.status_code in (422, 502) and "AI 变式题生成失败" in detail_text:
            code = "AI_GENERATION_FAILED"
        elif exc.status_code in (400, 422) and detail_text:
            code = f"HTTP_{exc.status_code}"
            params = {"detail": detail_text}

        if not request.headers.get("Accept-Language"):
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=exc.headers)

        body = {"error_code": code, "params": params}
        if exc.detail is not None:
            body["detail"] = exc.detail
        return JSONResponse(status_code=exc.status_code, content=body, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def localized_validation_error(request: Request, exc: RequestValidationError):
        if not request.headers.get("Accept-Language"):
            return JSONResponse(status_code=422, content={"detail": exc.errors()})
        return JSONResponse(status_code=422, content={"error_code": "HTTP_422", "params": {}, "detail": str(exc.errors())})

    @app.middleware("http")
    async def add_no_cache_for_html(request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path == "/" or path == "/index.html" or path.endswith(".html"):
            response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response

    app.include_router(system.router, prefix="/api/v1")
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(admin.router, prefix="/api/v1")
    app.include_router(users_route.router, prefix="/api/v1")
    app.include_router(banks.router, prefix="/api/v1")
    app.include_router(practice.router, prefix="/api/v1")
    app.include_router(ai.router, prefix="/api/v1")
    app.include_router(questions.router, prefix="/api/v1")
    app.include_router(imports.router, prefix="/api/v1")
    app.include_router(mistakes.router, prefix="/api/v1")
    app.include_router(learning.router, prefix="/api/v1")
    app.include_router(exams.router, prefix="/api/v1")
    app.include_router(sync.router, prefix="/api/v1")
    app.include_router(kills.router, prefix="/api/v1")
    app.include_router(assets.router, prefix="/api/v1")
    target_dist = Path(dist_dir) if dist_dir is not None else Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if target_dist.exists() and target_dist.is_dir():
        app.mount("/", StaticFiles(directory=str(target_dist), html=True), name="static")
    return app


app = create_app()
