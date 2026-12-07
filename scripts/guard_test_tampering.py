#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
guard_test_tampering.py - 防测试篡改物理检验脚本

CI 只检查 `git diff HEAD` 时，PR 中已提交的断言删除根本不在 diff 里，门禁形同
虚设。因此校验范围必须与审查对象一致：PR 检查 `base..head` 的提交差异，本地
开发保留"HEAD + 工作区"的未提交差异。

合法的契约变更通过精确登记放行（`tests/approved_test_changes.json`，由
`scripts/change_registry.py` 校验）：登记项必须命中"文件 + 被删除的断言 +
（可选的）替换断言"，不接受整文件白名单；登记了却在 diff 中找不到对应变更的
陈旧条目同样报错。

用法:
    python scripts/guard_test_tampering.py                     # 本地：HEAD + 未提交
    python scripts/guard_test_tampering.py --base A --head B   # PR：B 的提交差异
    python scripts/guard_test_tampering.py --check-registry    # 只校验登记表结构
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

# 针对 Windows 终端 GBK 编码进行加固
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# 易受篡改的测试断言："assert " 这类子串匹配会漏掉 self.assertEqual(...)、
# assertTrue(...) 等既有写法，因此按断言入口本身匹配；同时保留旧的
# assert_equal / expect 变体。
ASSERTION_PATTERN = re.compile(
    r"(?:\bassert\b|\bself\.assert|\bassert\.\w+|\bt\.(?:Error|Fatal|Fail|Errorf|Fatalf)\s*\()"
    r"|\bexpect\s*\("
    r"|\.(?:toBe|toEqual|toStrictEqual|toMatch|toContain|toHaveLength)\s*\("
)

DEFAULT_REGISTRY = Path(__file__).resolve().parent.parent / "tests" / "approved_test_changes.json"

ZERO_SHA = "0" * 40


def _run_git(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


def run_git_diff(base: str | None = None, head: str | None = None) -> str:
    """Read the diff the review actually covers.

    - explicit ``head``: committed changes from ``base`` to ``head`` (``base``
      may be empty or all-zero for a new branch: the merge base is used);
    - no arguments: the local working tree, ``git diff HEAD`` including
      uncommitted edits, falling back to a plain diff before the first commit.
    """
    if head:
        if base and base != ZERO_SHA:
            rev_range = f"{base}..{head}"
        else:
            rev_range = head
        res = _run_git(["diff", rev_range, "--unified=0"])
        if res.returncode != 0:
            raise SystemExit(
                f"⚠️ [防篡改检查] 无法读取 {rev_range} 的差异: {res.stderr.strip()}"
            )
        return res.stdout

    res = _run_git(["diff", "HEAD", "--unified=0"])
    if res.returncode != 0:
        # 如果没有 HEAD，回退到无 HEAD diff
        res = _run_git(["diff", "--unified=0"])
    return res.stdout


def _is_test_path(path: str) -> bool:
    """Test files by location or naming, not by a substring anywhere in the path.

    A substring match would treat this guard script itself
    (``scripts/guard_test_tampering.py``) as a test file and flag its own
    registry/documentation lines as removed assertions.

    The registry file itself is exempt for the same reason: it lives under
    ``tests/`` but stores *approval data* as JSON, so pruning a stale entry
    rewrites lines that read like assertions. Removing an entry only ever
    tightens the allowlist, so treating its own data as a tampering signal
    would block exactly the cleanup the guard demands and push authors into
    loosening the registry instead.
    """
    normalized = path.replace("\\", "/").lower()
    name = normalized.rsplit("/", 1)[-1]
    if name == "approved_test_changes.json":
        return False
    if "/tests/" in normalized or normalized.startswith("tests/"):
        return True
    return (
        name.startswith("test_")
        or "_test." in name
        or ".spec." in name
        or ".test." in name
    )


def _is_assertion_line(content: str) -> bool:
    return bool(ASSERTION_PATTERN.search(content))


def analyze_tampering(diff_text: str) -> list[dict]:
    """Return one record per assertion removed without a verbatim counterpart.

    Each record: ``{"file", "removed", "replacement", "added"}`` where
    ``replacement`` is the nearest added assertion in the same hunk (the
    rewrite), or ``None`` when that hunk added no assertion. ``added`` is every
    assertion the file gained in this diff, which is what a registry entry's
    optional ``added`` line is checked against. ``check_tampering`` renders the
    records as text.
    """
    changes: list[dict] = []
    added_by_file: dict[str, list[str]] = {}
    current_file = ""
    current = None

    def flush():
        nonlocal current
        if current is not None:
            changes.append(current)
        current = None

    for line in diff_text.splitlines():
        if line.startswith("diff --git "):
            flush()
            parts = line.split()
            current_file = parts[-1].lstrip("b/") if len(parts) >= 2 else ""
            continue

        if line.startswith("@@ "):
            flush()
            if _is_test_path(current_file):
                current = {"file": current_file, "removed": [], "added": []}
            continue

        if current is None:
            continue

        if line.startswith("-") and not line.startswith("---"):
            content = line[1:].strip()
            if _is_assertion_line(content):
                current["removed"].append(content)
        elif line.startswith("+") and not line.startswith("+++"):
            content = line[1:].strip()
            current["added"].append(content)
            if _is_assertion_line(content):
                added_by_file.setdefault(current["file"], []).append(content)
    flush()

    records: list[dict] = []
    for change in changes:
        still_available = list(change["added"])
        added_assertions = [line for line in change["added"] if _is_assertion_line(line)]
        used: list[str] = []
        for removed in change["removed"]:
            if removed in still_available:
                still_available.remove(removed)
                continue
            # 同一 hunk 里新增的断言视为这次改写的替换；逐条配对，避免同一个
            # 新断言为多条删除背书。
            replacement = None
            for candidate in added_assertions:
                if candidate not in used:
                    replacement = candidate
                    break
            if replacement is not None:
                used.append(replacement)
            records.append({
                "file": change["file"],
                "removed": removed,
                "replacement": replacement,
                "added": list(added_by_file.get(change["file"], [])),
            })
    return records


def check_tampering(diff_text: str) -> list[str]:
    """Text form of :func:`analyze_tampering` (kept for existing callers)."""
    violations = []
    for record in analyze_tampering(diff_text):
        violation = f"[{record['file']}] {record['removed']}"
        if record["replacement"] is not None:
            violation += f" -> {record['replacement']}"
        violations.append(violation)
    return violations


def _render(record: dict) -> str:
    text = f"[{record['file']}] {record['removed']}"
    if record["replacement"] is not None:
        text += f" -> {record['replacement']}"
    return text


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="防测试篡改物理检验")
    parser.add_argument("--base", default=None, help="PR 基线提交（新分支可留空）")
    parser.add_argument("--head", default=None, help="PR 头提交；省略时检查本地工作区")
    parser.add_argument("--registry", default=str(DEFAULT_REGISTRY), help="合法契约变更登记表")
    parser.add_argument("--check-registry", action="store_true", help="只校验登记表结构")
    args = parser.parse_args(argv)

    if str(Path(__file__).resolve().parent.parent) not in sys.path:
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from scripts.change_registry import entry_matches, load_registry

    registry_path = Path(args.registry)
    registry: list[dict] = []
    if registry_path.exists():
        try:
            registry = load_registry(registry_path)
        except (ValueError, OSError) as exc:
            print(f"❌ [防测试篡改] 合法变更登记表不可用: {exc}", file=sys.stderr)
            return 1
    elif args.check_registry:
        print(f"❌ [防测试篡改] 登记表不存在: {registry_path}", file=sys.stderr)
        return 1

    if args.check_registry and args.base:
        # 登记表自检：只校验结构，不做"是否陈旧"判定（那是对 diff 的校验）。
        print(f"✅ 登记表结构合法（{len(registry)} 条）")
        return 0

    try:
        diff_text = run_git_diff(args.base, args.head)
    except SystemExit as exc:
        print(str(exc), file=sys.stderr)
        return 1

    if not diff_text.strip():
        print("✅ 无可检查的差异")
        return 0

    records = analyze_tampering(diff_text)
    records_pairs = {(record["file"], record["removed"]) for record in records}
    unregistered: list[dict] = []
    registered: list[dict] = []
    for record in records:
        matched_entry = next((
            entry for entry in registry
            if entry_matches(entry, record["file"], record["removed"], record["added"])
        ), None)
        (registered if matched_entry is not None else unregistered).append(record)

    # Staleness is reported only when the check covers a full commit range. A
    # local `git diff HEAD` sees just the uncommitted slice, where entries for
    # already-committed changes are legitimately absent; flagging them there
    # would force deleting registrations the PR review still needs. Conversely,
    # entries for changes not yet committed (local mode) cannot be validated
    # either, so only the PR range can judge staleness at all.
    stale = [
        entry for entry in registry
        if args.head and (entry["file"], entry["removed"]) not in records_pairs
    ]

    if registered:
        print(f"ℹ️ 已登记且精确匹配的合法契约变更 {len(registered)} 条：")
        for record in registered:
            print(f"  ✅ {_render(record)}")

    if stale:
        print("\n⚠️ [防测试篡改] 登记表中的条目在本次差异中找不到对应变更：", file=sys.stderr)
        for entry in stale:
            print(f"  🟠 [{entry['file']}] {entry['removed']}", file=sys.stderr)
        print("请删除已失效的登记，避免白名单长期漂移。\n", file=sys.stderr)
        return 1

    if unregistered:
        print("\n❌ [防测试篡改警报 (Anti-Test Tampering Gate)]", file=sys.stderr)
        print("检测到既有测试文件的断言预期被修改或删除！", file=sys.stderr)
        print("严格禁止通过篡改/弱化旧测试断言来伪造全绿，请正面修复业务逻辑。\n", file=sys.stderr)
        for record in unregistered:
            print(f"  🔴 {_render(record)}", file=sys.stderr)
        print("\n如确系合法的需求变更，请在提交说明中显式注明、在 DECISIONS.md 中记录，"
              "并在 tests/approved_test_changes.json 中登记该条断言（不接受整文件白名单）。",
              file=sys.stderr)
        return 1

    print("✅ 防测试篡改检查通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
