"""SQLite connection and versioned migration runner for EasyExam v1."""
from contextlib import contextmanager
from pathlib import Path
import sqlite3
from typing import Generator


def get_connection(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 10000")
    return conn


MIGRATIONS = {
    1: """
    CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE user_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_user_sessions_token ON user_sessions(token_hash);
    CREATE TABLE question_banks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '默认分类',
        is_deleted INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE question_bank_members (
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('ADMIN', 'EDITOR', 'MEMBER')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(bank_id, user_id)
    );
    CREATE TABLE questions (
        id TEXT PRIMARY KEY,
        created_by TEXT NOT NULL REFERENCES users(id),
        is_deleted INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE question_versions (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        version_number INTEGER NOT NULL,
        type TEXT NOT NULL,
        stem TEXT NOT NULL,
        options_json TEXT NOT NULL DEFAULT '[]',
        answer TEXT NOT NULL DEFAULT '',
        explanation TEXT NOT NULL DEFAULT '',
        difficulty INTEGER NOT NULL DEFAULT 3,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(question_id, version_number)
    );
    CREATE TABLE bank_question_items (
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(bank_id, question_id)
    );
    CREATE INDEX idx_bank_question_items_question ON bank_question_items(question_id);
    """,
    2: """
    CREATE TABLE practice_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE RESTRICT,
        mode TEXT NOT NULL,
        total_questions INTEGER NOT NULL DEFAULT 0,
        current_index INTEGER NOT NULL DEFAULT 0,
        time_spent INTEGER NOT NULL DEFAULT 0,
        time_limit INTEGER NOT NULL DEFAULT 0,
        is_completed INTEGER NOT NULL DEFAULT 0,
        score REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE answer_attempts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE RESTRICT,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE RESTRICT,
        user_answer_json TEXT NOT NULL,
        score_ratio REAL NOT NULL DEFAULT 0,
        correctness TEXT NOT NULL,
        mastery_status TEXT NOT NULL,
        time_spent INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_attempts_user_question ON answer_attempts(user_id, question_id);
    CREATE TABLE learning_records (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        mistake_count INTEGER NOT NULL DEFAULT 0,
        consecutive_correct INTEGER NOT NULL DEFAULT 0,
        mastery_status TEXT NOT NULL DEFAULT 'UNSEEN',
        is_cleared INTEGER NOT NULL DEFAULT 0,
        last_attempt_at TEXT,
        PRIMARY KEY(user_id, question_id)
    );
    CREATE TABLE fsrs_cards (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        state INTEGER NOT NULL DEFAULT 0,
        stability REAL NOT NULL DEFAULT 0,
        difficulty REAL NOT NULL DEFAULT 5,
        due_at TEXT,
        PRIMARY KEY(user_id, question_id)
    );
    CREATE TABLE kill_records (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        killed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(user_id, question_id)
    );
    CREATE TABLE learning_events (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        aggregate_type TEXT NOT NULL,
        aggregate_id TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    """,
    3: """
    CREATE TABLE explanation_versions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE RESTRICT,
        source TEXT NOT NULL CHECK(source IN ('OFFICIAL', 'AI', 'WEB', 'PERSONAL')),
        content TEXT NOT NULL,
        provider TEXT,
        is_candidate INTEGER NOT NULL DEFAULT 1,
        is_adopted INTEGER NOT NULL DEFAULT 0,
        parent_version_id TEXT REFERENCES explanation_versions(id),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_explanation_question ON explanation_versions(user_id, question_id, created_at);
    CREATE TABLE explanation_evidence (
        id TEXT PRIMARY KEY,
        explanation_id TEXT NOT NULL REFERENCES explanation_versions(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        url TEXT,
        summary TEXT,
        retrieved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    """,
    4: """
    ALTER TABLE practice_sessions ADD COLUMN answers_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE practice_sessions ADD COLUMN flags_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE practice_sessions ADD COLUMN questions_json TEXT NOT NULL DEFAULT '[]';
    """,
    5: """
    CREATE TABLE exam_profiles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE exam_blueprints (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL REFERENCES exam_profiles(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL DEFAULT 1,
        blueprint_json TEXT NOT NULL,
        created_by TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(profile_id, version_number)
    );
    CREATE TABLE chapters (
        id TEXT PRIMARY KEY,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES chapters(id),
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE knowledge_tags (
        id TEXT PRIMARY KEY,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        UNIQUE(bank_id, name)
    );
    """,
    6: """
    CREATE TABLE personal_assets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT REFERENCES questions(id) ON DELETE CASCADE,
        knowledge_tag_id TEXT REFERENCES knowledge_tags(id) ON DELETE CASCADE,
        asset_type TEXT NOT NULL CHECK(asset_type IN ('NOTE', 'SUMMARY', 'MNEMONIC')),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE import_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bank_id TEXT REFERENCES question_banks(id) ON DELETE SET NULL,
        filename TEXT,
        format TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING', 'PRECHECK_FAILED', 'IMPORTED', 'FAILED')),
        reason TEXT,
        imported_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT
    );
    """,
    7: """
    CREATE TABLE mistake_records (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        bank_id TEXT REFERENCES question_banks(id) ON DELETE SET NULL,
        mistake_count INTEGER NOT NULL DEFAULT 0,
        consecutive_correct INTEGER NOT NULL DEFAULT 0,
        is_cleared INTEGER NOT NULL DEFAULT 0,
        last_review_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(user_id, question_id)
    );
    CREATE INDEX idx_mistake_records_user_bank ON mistake_records(user_id, bank_id, is_cleared);
    """,
    8: """
    ALTER TABLE practice_sessions ADD COLUMN exam_profile_id TEXT REFERENCES exam_profiles(id) ON DELETE SET NULL;
    ALTER TABLE practice_sessions ADD COLUMN blueprint_id TEXT REFERENCES exam_blueprints(id) ON DELETE SET NULL;
    """,
    9: """
    ALTER TABLE fsrs_cards ADD COLUMN last_review_at TEXT;
    ALTER TABLE answer_attempts ADD COLUMN fsrs_rating INTEGER CHECK(fsrs_rating BETWEEN 1 AND 4);
    ALTER TABLE answer_attempts ADD COLUMN mistake_cause TEXT;
    ALTER TABLE mistake_records ADD COLUMN mistake_cause TEXT;
    """,
    10: """
    CREATE TABLE weak_question_flags (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(user_id, question_id)
    );
    """,
    11: """
    ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
    """,
    12: """
    ALTER TABLE answer_attempts ADD COLUMN card_snapshot_json TEXT;
    """,
    13: """
    -- Adapted from MiaowTest (commit 803dadc, MIT License)
    CREATE TABLE ai_conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE RESTRICT,
        title TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_ai_conversations_user_qv ON ai_conversations(user_id, question_version_id);
    CREATE TABLE ai_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        parent_message_id TEXT REFERENCES ai_messages(id) ON DELETE SET NULL,
        message_status TEXT NOT NULL DEFAULT 'success' CHECK(message_status IN ('sending', 'success', 'error')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(conversation_id, sequence)
    );
    CREATE INDEX idx_ai_messages_conv_seq ON ai_messages(conversation_id, sequence);
    """,
    14: """
    -- Multi-device concurrent conflict tracking (SPEC §2.1)
    CREATE TABLE question_conflicts (
        id TEXT PRIMARY KEY,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        base_version_number INTEGER NOT NULL,
        server_version_number INTEGER NOT NULL,
        client_version_number INTEGER NOT NULL,
        is_resolved INTEGER NOT NULL DEFAULT 0,
        resolved_version_number INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT
    );
    CREATE INDEX idx_question_conflicts_unresolved ON question_conflicts(question_id, is_resolved);
    """,
    15: """
    -- Exam & practice session runtime config (EE-002: record_mistakes, etc.)
    ALTER TABLE practice_sessions ADD COLUMN config_json TEXT NOT NULL DEFAULT '{}';
    """,
    16: """
    -- Question entities, tags linking, and AI variant drafts (EE-005, EE-007)
    ALTER TABLE question_versions ADD COLUMN chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL;
    CREATE TABLE question_tag_items (
        question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES knowledge_tags(id) ON DELETE CASCADE,
        PRIMARY KEY(question_version_id, tag_id)
    );
    CREATE INDEX idx_qti_tag ON question_tag_items(tag_id);
    CREATE TABLE ai_question_drafts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original_question_id TEXT REFERENCES questions(id) ON DELETE SET NULL,
        target_bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        stem TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'SINGLE',
        options_json TEXT NOT NULL DEFAULT '[]',
        answer TEXT NOT NULL DEFAULT '',
        explanation TEXT NOT NULL DEFAULT '',
        difficulty INTEGER NOT NULL DEFAULT 3,
        tags_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'ACCEPTED', 'DISCARDED')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_ai_drafts_user ON ai_question_drafts(user_id, status);
    """,
    17: """
    -- Audit logs for historical re-grading and critical changes (EE-006)
    CREATE TABLE audit_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_audit_logs_user_action ON audit_logs(user_id, action);
    CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

    -- Persistent AI & Search user configuration with secret protection (EE-009)
    CREATE TABLE user_ai_configs (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        ai_provider TEXT NOT NULL DEFAULT 'openai',
        ai_api_base TEXT NOT NULL DEFAULT 'https://api.openai.com/v1',
        ai_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
        ai_api_key TEXT NOT NULL DEFAULT '',
        search_provider TEXT NOT NULL DEFAULT 'open-webSearch',
        search_api_key TEXT NOT NULL DEFAULT '',
        search_api_base TEXT NOT NULL DEFAULT 'http://localhost:8000/v1/search',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Ambiguous/uncertain PDF parsing candidate drafts for manual correction (EE-021)
    CREATE TABLE pdf_import_drafts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        candidate_questions_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'CONFIRMED', 'DISCARDED')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_pdf_drafts_user_bank ON pdf_import_drafts(user_id, bank_id, status);
    """,
    18: """
    -- Persist uploaded reference files so notes/materials can be previewed and downloaded later.
    ALTER TABLE personal_assets ADD COLUMN file_name TEXT;
    ALTER TABLE personal_assets ADD COLUMN mime_type TEXT;
    ALTER TABLE personal_assets ADD COLUMN storage_key TEXT;
    """,
    19: """
    -- Give archiving a real timestamp so it stays distinguishable from deletion.
    -- is_deleted remains the visibility source of truth while archived_at is the audit trail.
    ALTER TABLE questions ADD COLUMN archived_at TEXT;
    UPDATE questions SET archived_at = updated_at WHERE is_deleted = 1 AND archived_at IS NULL;
    """,
    20: """
    -- Session outcomes become first-class: distinguish completed from abandoned
    -- and persist the report once. is_completed stays the derived column so all
    -- existing visibility queries keep working.
    ALTER TABLE practice_sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
    ALTER TABLE practice_sessions ADD COLUMN completed_at TEXT;
    ALTER TABLE practice_sessions ADD COLUMN result_json TEXT;
    UPDATE practice_sessions SET status = 'completed', completed_at = COALESCE(completed_at, updated_at) WHERE is_completed = 1;
    CREATE INDEX idx_practice_sessions_user_status ON practice_sessions(user_id, status);
    """,
    21: """
    -- Instance-level administration and collaboration (P4).
    -- users.is_admin is the instance role, while bank roles stay in question_bank_members.
    ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE instance_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL DEFAULT ''
    );
    ALTER TABLE user_sessions ADD COLUMN user_agent TEXT;
    ALTER TABLE user_sessions ADD COLUMN last_seen_at TEXT;
    CREATE INDEX idx_question_bank_members_user ON question_bank_members(user_id);
    """,
    22: """
    -- P5: resumable import drafts and cancellable asynchronous import jobs.
    CREATE TABLE import_drafts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bank_id TEXT NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
        source_kind TEXT NOT NULL DEFAULT 'file',
        filename TEXT,
        step INTEGER NOT NULL DEFAULT 1,
        state_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CONSUMED', 'DISCARDED')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_import_drafts_user_bank ON import_drafts(user_id, bank_id, status);

    -- import_jobs gains RUNNING/COMPLETED/CANCELLED plus progress reporting.
    -- SQLite cannot widen a CHECK constraint in place, so rebuild and copy rows.
    ALTER TABLE import_jobs RENAME TO import_jobs_legacy;
    CREATE TABLE import_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        bank_id TEXT REFERENCES question_banks(id) ON DELETE SET NULL,
        filename TEXT,
        format TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN (
            'PENDING', 'RUNNING', 'PRECHECK_FAILED', 'IMPORTED', 'COMPLETED', 'FAILED', 'CANCELLED'
        )),
        reason TEXT,
        imported_count INTEGER NOT NULL DEFAULT 0,
        progress INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT
    );
    INSERT INTO import_jobs(
        id, user_id, bank_id, filename, format, status, reason, imported_count, created_at, completed_at
    )
    SELECT id, user_id, bank_id, filename, format, status, reason, imported_count, created_at, completed_at
    FROM import_jobs_legacy;
    DROP TABLE import_jobs_legacy;
    """,
    23: """
    -- Decision 2 (docs/UX_CORE_REDESIGN_2026-11-13.md §7.5/§7.6): a question
    -- belongs to exactly one bank. Enforce it at the write layer with triggers
    -- rather than a UNIQUE index so installations that already hold historical
    -- duplicates can still upgrade. The triggers only guard new writes; legacy
    -- rows are left untouched for explicit cleanup.
    CREATE TRIGGER IF NOT EXISTS trg_bank_question_single_bank
    BEFORE INSERT ON bank_question_items
    WHEN EXISTS (SELECT 1 FROM bank_question_items WHERE question_id = NEW.question_id)
    BEGIN
        SELECT RAISE(ABORT, 'question already belongs to a bank');
    END;

    -- An UPDATE could otherwise attach a second membership. Excluding the row
    -- being updated keeps no-op updates and legitimate single-home rewrites valid.
    CREATE TRIGGER IF NOT EXISTS trg_bank_question_single_bank_update
    BEFORE UPDATE OF question_id ON bank_question_items
    WHEN EXISTS (
        SELECT 1 FROM bank_question_items
        WHERE question_id = NEW.question_id
          AND NOT (bank_id = OLD.bank_id AND question_id = OLD.question_id)
    )
    BEGIN
        SELECT RAISE(ABORT, 'question already belongs to a bank');
    END;
    """,
    24: """
    -- P4 formal integration Phase 1 (CORE-INVARIANTS I2): an Attempt is an
    -- immutable historical fact, and the current interpretation of that fact
    -- lives in a separate, recomputable CurrentAdjudication row.
    --
    -- evaluator_at_time records the evaluator KIND that produced the
    -- correctness at the moment of the attempt (AUTO_RULE, UNGRADED, HUMAN),
    -- not a timestamp. created_at stays the write/submission time; the two are
    -- different facts. Rows that predate this column carry no evidence of which
    -- evaluator ran, so they are recorded as UNKNOWN_LEGACY rather than guessed
    -- from created_at.
    ALTER TABLE answer_attempts ADD COLUMN evaluator_at_time TEXT;
    -- The session mode at attempt time, so a later mode change or a deleted
    -- session cannot change how the attempt is interpreted.
    ALTER TABLE answer_attempts ADD COLUMN session_mode TEXT;
    -- Provenance marker for rows whose correctness may have been rewritten by
    -- the retired "regrade history" path. The migration never repairs values;
    -- it only records that the original fact is not fully trustworthy.
    ALTER TABLE answer_attempts ADD COLUMN history_provenance TEXT;

    CREATE TABLE current_adjudications (
        attempt_id TEXT PRIMARY KEY REFERENCES answer_attempts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
        based_on_question_version_id TEXT NOT NULL REFERENCES question_versions(id) ON DELETE RESTRICT,
        current_correctness TEXT NOT NULL,
        current_score_ratio REAL NOT NULL DEFAULT 0,
        previous_correctness_at_time TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT 'ANSWER_CHANGED',
        adjudicated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX idx_current_adjudications_user_question
        ON current_adjudications(user_id, question_id);
    CREATE INDEX idx_attempts_question_created
        ON answer_attempts(question_id, created_at);

    UPDATE answer_attempts
    SET evaluator_at_time = 'UNKNOWN_LEGACY'
    WHERE evaluator_at_time IS NULL;

    UPDATE answer_attempts
    SET session_mode = (
        SELECT s.mode FROM practice_sessions s WHERE s.id = answer_attempts.session_id
    )
    WHERE session_mode IS NULL;

    UPDATE answer_attempts
    SET history_provenance = 'legacy_regrade_suspect'
    WHERE history_provenance IS NULL
      AND EXISTS (
          SELECT 1 FROM audit_logs al
          WHERE al.action = 'QUESTION_REGRADED'
            AND al.entity_type = 'QUESTION'
            AND al.entity_id = answer_attempts.question_id
            AND al.created_at >= answer_attempts.created_at
      );
    """,
    25: """
    -- Migration 24 briefly stored created_at in evaluator_at_time, which is a
    -- timestamp rather than the evaluator kind the column means. A database
    -- that already applied that version must be normalised without inventing a
    -- historical evaluator: any non-kind value becomes UNKNOWN_LEGACY.
    UPDATE answer_attempts
    SET evaluator_at_time = 'UNKNOWN_LEGACY'
    WHERE evaluator_at_time IS NOT NULL
      AND evaluator_at_time NOT IN ('AUTO_RULE', 'UNGRADED', 'HUMAN', 'UNKNOWN_LEGACY');
    """,
    26: """
    -- P4 mock-exam domain integration. Timed exams get a persisted server
    -- deadline; grace is a product parameter rather than a code constant; the
    -- submission path and one-shot learning settlement are recorded on the row.
    --
    -- deadline_at IS NULL means "untimed" for a NEW exam, but legacy rows also
    -- have NULL here, so timed legacy exams are backfilled below. A row with a
    -- NULL deadline and a zero time_limit is therefore genuinely untimed.
    ALTER TABLE practice_sessions ADD COLUMN deadline_at TEXT;
    ALTER TABLE practice_sessions ADD COLUMN grace_seconds INTEGER NOT NULL DEFAULT 60;
    ALTER TABLE practice_sessions ADD COLUMN submitted_via TEXT;
    ALTER TABLE practice_sessions ADD COLUMN settled_at TEXT;

    -- Backfill the hard deadline only for timed legacy exams that are still
    -- active. Completed rows keep NULL: their report is already immutable and
    -- must not gain a synthetic deadline.
    UPDATE practice_sessions
    SET deadline_at = datetime(
        replace(COALESCE(created_at, CURRENT_TIMESTAMP), 'T', ' '),
        '+' || (CAST(time_limit AS INTEGER) * 60) || ' seconds'
    )
    WHERE mode = 'EXAM' AND is_completed = 0 AND CAST(time_limit AS INTEGER) > 0
      AND deadline_at IS NULL;

    -- An active legacy exam may already have written learning state per answer
    -- under the old code. Whether that settlement is complete cannot be proven,
    -- so its learning settlement is marked unknown and must not be replayed.
    UPDATE practice_sessions
    SET settled_at = 'UNKNOWN_LEGACY'
    WHERE mode = 'EXAM' AND is_completed = 0 AND settled_at IS NULL
      AND EXISTS (SELECT 1 FROM answer_attempts a WHERE a.session_id = practice_sessions.id);

    CREATE INDEX idx_practice_sessions_exam_deadline
        ON practice_sessions(mode, is_completed, deadline_at);
    """,
}


def _split_sql_statements(script: str) -> Generator[str, None, None]:
    """Split a migration script on semicolons without cutting trigger bodies.

    Migration scripts contain triggers, whose BEGIN ... END bodies hold internal
    semicolons. `sqlite3.complete_statement` understands both nested trigger
    bodies and quoted literals/comments, so it identifies the real boundaries
    while the migration still runs statement-by-statement inside one transaction.
    """
    buffer = ""
    for char in script:
        buffer += char
        if char != ";" or not sqlite3.complete_statement(buffer):
            continue
        statement = buffer.strip()
        buffer = ""
        if _has_sql_content(statement):
            yield statement
    tail = buffer.strip()
    if _has_sql_content(tail):
        yield tail


def _has_sql_content(statement: str) -> bool:
    """Whether a fragment is more than whitespace and `--` comment lines."""
    return any(line.strip() and not line.strip().startswith("--") for line in statement.splitlines())


# Migrations that rebuild an existing table. Their INSERT ... SELECT re-inserts
# historical rows, so they must run with foreign-key enforcement disabled; see
# `migrate()` for why. Keep this list explicit so a new rebuild is a conscious
# decision rather than something a future migration inherits by accident.
MIGRATIONS_REBUILDING_TABLES = frozenset({22})


def migrate(db_path: str) -> None:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = get_connection(str(path))
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
        applied = {row[0] for row in conn.execute("SELECT version FROM schema_migrations")}
        for version in sorted(MIGRATIONS):
            if version in applied:
                continue
            # SQLite's documented table-rebuild procedure runs with foreign keys
            # disabled, and this is not cosmetic: the rebuild re-inserts every
            # existing row, and a long-lived database can already contain orphan
            # rows whose parent was deleted before constraints were enforced
            # (EasyExam's own production baseline has such rows). With enforcement
            # on, the first orphan aborts the whole upgrade and the schema stops
            # short. The migration neither creates nor repairs those legacy
            # violations; it only stops them from blocking a schema change.
            rebuild = version in MIGRATIONS_REBUILDING_TABLES
            if rebuild:
                conn.commit()
                conn.execute("PRAGMA foreign_keys = OFF")
            try:
                conn.execute("BEGIN IMMEDIATE")
                try:
                    for stmt in _split_sql_statements(MIGRATIONS[version]):
                        conn.execute(stmt)
                    conn.execute("INSERT INTO schema_migrations(version) VALUES (?)", (version,))
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
            finally:
                if rebuild:
                    conn.execute("PRAGMA foreign_keys = ON")
    finally:
        conn.close()


@contextmanager
def transaction(db_path: str) -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
