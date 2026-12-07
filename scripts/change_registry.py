#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Signed-off register of legitimate contract changes to existing tests.

The anti-tampering gate must not be bypassed, weakened, or made file-wide. When
a legitimate requirement change really does replace an existing assertion, the
author registers *that exact change* here — file, removed assertion, optional
replacement assertion — and records the reason in DECISIONS.md and the commit
message.

A registry entry is scoped: the removed line must match verbatim and, when an
``added`` line is given, that exact replacement must appear among the file's
added lines too. Entries name one assertion, never a whole file, so an
unrelated weakening in the same file is still caught. Stale entries (whose
transition no longer appears) are reported rather than silently trusted.
"""
from __future__ import annotations

import json
from pathlib import Path

REGISTRY_SCHEMA = 1


def _norm(text: str) -> str:
    return " ".join(str(text or "").split())


def load_registry(path: str | Path) -> list[dict]:
    """Load and validate the registry; unreadable data fails closed."""
    raw = Path(path).read_text(encoding="utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != REGISTRY_SCHEMA:
        raise ValueError("change registry has an unsupported schema")
    entries = data.get("entries")
    if not isinstance(entries, list):
        raise ValueError("change registry entries must be a list")
    validated = []
    for index, entry in enumerate(entries):
        if not isinstance(entry, dict):
            raise ValueError(f"registry entry #{index} is not an object")
        file_name = entry.get("file")
        removed = entry.get("removed")
        reason = entry.get("reason")
        if not isinstance(file_name, str) or not file_name.strip():
            raise ValueError(f"registry entry #{index} needs a file")
        if not isinstance(removed, str) or not removed.strip():
            raise ValueError(f"registry entry #{index} needs a removed assertion")
        if not isinstance(reason, str) or not reason.strip():
            raise ValueError(f"registry entry #{index} needs a documented reason")
        added = entry.get("added")
        if added is not None and (not isinstance(added, str) or not added.strip()):
            raise ValueError(f"registry entry #{index} has an invalid added line")
        validated.append({
            "file": _norm(file_name),
            "removed": _norm(removed),
            "added": _norm(added) if added else None,
            "reason": reason.strip(),
        })
    return validated


def entry_matches(entry: dict, file_name: str, removed: str, added_lines: list[str]) -> bool:
    if _norm(file_name) != entry["file"] or _norm(removed) != entry["removed"]:
        return False
    if entry["added"] is not None:
        return any(_norm(line) == entry["added"] for line in added_lines)
    return True
