#!/usr/bin/env python3
"""
test_guard_checks.py - 门禁脚本红绿变异验证与自测套件

根据 TESTING.md 第 7 条（门禁即证据）：
一条没红过的门禁视为不存在。本测试套件物理验证：
1. scan_hardcoded_paths.py 遇到真实硬编码路径能红（打坏变红），合规代码全绿；
2. guard_test_tampering.py 遇到篡改能有效识别；
3. 当前仓库通过所有硬门禁。
"""

import json
import sys
import unittest
from pathlib import Path

# 针对 Windows 终端 GBK 编码进行加固
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from scripts.scan_hardcoded_paths import scan_file, FORBIDDEN_PATTERNS


class GuardMutationTest(unittest.TestCase):
    """验证门禁脚本的红绿变异有效性。"""

    def setUp(self):
        self.repo_root = Path(__file__).resolve().parent.parent

    def test_scan_hardcoded_paths_detects_violation(self):
        """变异实证（红）：扫描到 Windows/Unix 用户路径必须报警。"""
        bad_sample = self.repo_root / "tests" / "_temp_bad_path_sample.py"
        try:
            bad_prefix = "C:" + "\\Users\\" + "dummy"
            bad_sample.write_text(
                f'# 临时破坏样本\npath = "{bad_prefix}\\\\secret.txt"\n',
                encoding="utf-8"
            )
            violations = scan_file(bad_sample)
            self.assertTrue(len(violations) > 0, "门禁未能检出 Windows 本地用户绝对路径！")
            self.assertIn("Windows 本地用户绝对路径", violations[0])
        finally:
            if bad_sample.exists():
                bad_sample.unlink()

    def test_scan_hardcoded_paths_accepts_clean_file(self):
        """变异实证（绿）：合规的相对路径不被误报。"""
        good_sample = self.repo_root / "tests" / "_temp_good_path_sample.py"
        try:
            good_sample.write_text(
                'from pathlib import Path\nbase = Path(__file__).resolve().parent / "data"\n',
                encoding="utf-8"
            )
            violations = scan_file(good_sample)
            self.assertEqual(len(violations), 0, f"合规相对路径被误报: {violations}")
        finally:
            if good_sample.exists():
                good_sample.unlink()

    def test_repo_is_currently_clean_of_hardcoded_paths(self):
        """全仓断言：当前仓库内无任何违规硬编码绝对路径。"""
        import subprocess
        res = subprocess.run(
            [sys.executable, str(self.repo_root / "scripts" / "scan_hardcoded_paths.py")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace"
        )
        self.assertEqual(res.returncode, 0, f"Hardcoded path scan returned non-zero:\n{res.stdout}\n{res.stderr}")

class TamperGuardDiffAnalysisTest(unittest.TestCase):
    """防篡改门禁的 diff 解析必须区分"换行规范化"与"真的改断言"。"""

    @staticmethod
    def _diff(*lines: str, path: str = "frontend/tests/sample.test.js") -> str:
        header = chr(10).join([
            f"diff --git a/{path} b/{path}",
            f"--- a/{path}",
            f"+++ b/{path}",
            "@@ -1,3 +1,3 @@",
            "",
        ])
        return header + chr(10).join(lines) + chr(10)

    def test_identical_removal_and_addition_is_not_tampering(self):
        """CRLF 与 LF 的差异会把同一行同时放进删除与新增侧，不应报警。"""
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff(
            "-  expect(wrapper.text()).toBe('题库')",
            "+  expect(wrapper.text()).toBe('题库')",
        )
        self.assertEqual(check_tampering(diff), [])

    def test_removed_assertion_is_still_reported(self):
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff("-  expect(wrapper.text()).toBe('题库')")
        violations = check_tampering(diff)
        self.assertEqual(len(violations), 1)
        self.assertIn("expect(wrapper.text()).toBe", violations[0])

    def test_rewritten_assertion_is_still_reported(self):
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff(
            "-  expect(wrapper.text()).toBe('题库')",
            "+  expect(wrapper.text()).toBeTruthy()",
        )
        self.assertEqual(len(check_tampering(diff)), 1)

    def test_one_of_two_removed_assertions_is_enough_to_report(self):
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff(
            "-  expect(a).toBe(1)",
            "-  expect(b).toBe(2)",
            "+  expect(a).toBe(1)",
        )
        violations = check_tampering(diff)
        self.assertEqual(len(violations), 1)
        self.assertIn("expect(b).toBe(2)", violations[0])

    def test_python_unittest_assertions_are_recognised(self):
        """旧实现只匹配 "assert " 子串，漏掉了 self.assertEqual(...) 等写法。"""
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff(
            '-        self.assertEqual(attempt["correctness"], "CORRECT")',
            '-        self.assertIsNotNone(audit)',
            path="tests/test_sample.py",
        )
        violations = check_tampering(diff)
        self.assertEqual(len(violations), 2, violations)
        self.assertTrue(any("assertEqual" in v for v in violations))
        self.assertTrue(any("assertIsNotNone" in v for v in violations))

    def test_guard_script_itself_is_not_treated_as_a_test_file(self):
        """`scripts/guard_test_tampering.py` 只是名字里含 test_，不是测试文件。"""
        from scripts.guard_test_tampering import check_tampering

        diff = self._diff(
            '-ASSERTION_KEYWORDS = ("assert ", "expect(")',
            '+ASSERTION_PATTERN = "assert"',
            path="scripts/guard_test_tampering.py",
        )
        self.assertEqual(check_tampering(diff), [])


class WhitespaceGateTest(unittest.TestCase):
    """空白门禁必须与 CI 的 `git diff --check` 同判据。

    `check_whitespace.py` 过去在测试前先 `rstrip("\\r\\n")`，因此永远看不到
    CRLF；CI 第二步 `git diff --check` 却把新增行行尾的 `\\r` 判为 trailing
    whitespace。PR #100 的 5d51e59 正是"本地全绿、CI 变红"。
    """

    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def _check(self, name: str, payload: bytes) -> int:
        from scripts.check_whitespace import check_file

        path = self.dir / name
        path.write_bytes(payload)
        return check_file(str(path))

    def test_crlf_file_is_reported(self):
        self.assertEqual(self._check("crlf.py", b"a = 1\r\nb = 2\r\n"), 1)

    def test_lf_file_is_clean(self):
        self.assertEqual(self._check("lf.py", b"a = 1\nb = 2\n"), 0)

    def test_trailing_space_is_still_reported(self):
        self.assertEqual(self._check("trail.py", b"a = 1  \n"), 1)

    def test_lone_cr_inside_a_line_is_not_flagged(self):
        """DECISIONS.md 里有一个作为正文的字面 `\\r`，不是行尾，不能误报。"""
        self.assertEqual(self._check("prose.md", "行尾 `\\r` 被判为空白\n".encode("utf-8")), 0)


class GuardRangeAndRegistryTests(unittest.TestCase):
    """§10: the gate must judge the real PR diff and only pass scoped, signed-off changes."""

    def setUp(self):
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name) / "repo"
        self.repo.mkdir()
        self._git("init", "-q")
        self._git("config", "user.email", "guard@example.test")
        self._git("config", "user.name", "Guard Test")
        self._git("config", "core.autocrlf", "false")
        self.registry_path = Path(self.tmp.name) / "registry.json"
        self._write_registry([])

    def tearDown(self):
        self.tmp.cleanup()

    def _git(self, *args):
        import subprocess
        return subprocess.run(
            ["git", *args], cwd=self.repo, capture_output=True, text=True,
            encoding="utf-8", errors="replace",
        )

    def _commit(self, files, message):
        for name, content in files.items():
            path = self.repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        self._git("add", "-A")
        res = self._git("commit", "-q", "-m", message)
        self.assertEqual(res.returncode, 0, res.stderr)
        return self._git("rev-parse", "HEAD").stdout.strip()

    def _write_registry(self, entries):
        import json
        self.registry_path.write_text(json.dumps({"schema": 1, "entries": entries}), encoding="utf-8")

    def _guard(self, *args):
        import subprocess
        return subprocess.run(
            [sys.executable, str(Path(__file__).resolve().parent.parent / "scripts" / "guard_test_tampering.py"),
             "--registry", str(self.registry_path), *args],
            cwd=self.repo, capture_output=True, text=True, encoding="utf-8", errors="replace",
        )

    TEST_FILE = "frontend/tests/sample.test.js"
    BASE = "\n".join([
        "describe('sample', () => {",
        "  it('one', () => {",
        "    expect(a).toBe(1)",
        "  })",
        "  it('two', () => {",
        "    expect(b).toBe(2)",
        "  })",
        "})",
        "",
    ])

    def _base_commit(self):
        return self._commit({self.TEST_FILE: self.BASE}, "base")

    def test_committed_illegal_assertion_deletion_is_caught(self):
        """CI 以前只看 `git diff HEAD`，已提交的删除根本不在 diff 中。"""
        base = self._base_commit()
        head = self._commit({
            self.TEST_FILE: self.BASE.replace("    expect(b).toBe(2)\n", ""),
        }, "drop assertion")
        # The worktree is clean: the old local-only check would say "no changes".
        self.assertEqual(self._guard().returncode, 0)
        result = self._guard("--base", base, "--head", head)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("expect(b).toBe(2)", result.stderr)

    def test_uncommitted_illegal_modification_is_caught(self):
        self._base_commit()
        (self.repo / self.TEST_FILE).write_text(
            self.BASE.replace("expect(b).toBe(2)", "expect(b).toBeTruthy()"), encoding="utf-8",
        )
        result = self._guard()
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("expect(b).toBe(2)", result.stderr)

    def test_clearly_scoped_approved_contract_change_passes(self):
        base = self._base_commit()
        head = self._commit({
            self.TEST_FILE: self.BASE.replace("expect(b).toBe(2)", "expect(b).toBeUndefined()"),
        }, "approved change")
        self._write_registry([{
            "file": self.TEST_FILE,
            "removed": "expect(b).toBe(2)",
            "added": "expect(b).toBeUndefined()",
            "reason": "DECISIONS.md: documented contract change",
        }])
        result = self._guard("--base", base, "--head", head)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("已登记", result.stdout)

    def test_another_unregistered_weakening_in_the_same_file_is_rejected(self):
        """登记某一条断言不得变成整个文件的白名单。"""
        base = self._base_commit()
        changed = (
            self.BASE
            .replace("expect(a).toBe(1)", "expect(a).toBeUndefined()")
            .replace("expect(b).toBe(2)", "expect(b).toBeTruthy()")
        )
        head = self._commit({self.TEST_FILE: changed}, "one approved, one not")
        self._write_registry([{
            "file": self.TEST_FILE,
            "removed": "expect(a).toBe(1)",
            "added": "expect(a).toBeUndefined()",
            "reason": "DECISIONS.md: documented contract change",
        }])
        result = self._guard("--base", base, "--head", head)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("expect(b).toBe(2)", result.stderr)
        self.assertNotIn("expect(a).toBe(1)", result.stderr.split("请删除")[0].split("已登记")[-1])

    def test_stale_registry_entry_is_reported(self):
        base = self._base_commit()
        head = self._commit({self.TEST_FILE: self.BASE + "// touched\n"}, "touch only")
        self._write_registry([{
            "file": self.TEST_FILE,
            "removed": "expect(c).toBe(3)",
            "reason": "no longer applies",
        }])
        result = self._guard("--base", base, "--head", head)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("找不到对应变更", result.stderr)

    def test_registry_entry_without_reason_is_rejected(self):
        from scripts.change_registry import load_registry

        self._write_registry([{"file": self.TEST_FILE, "removed": "expect(a).toBe(1)"}])
        with self.assertRaises(ValueError):
            load_registry(self.registry_path)

    def test_pruning_a_stale_registry_entry_is_not_itself_tampering(self):
        """删除陈旧登记只会收紧白名单，不能反过来被当作篡改。

        The registry lives under ``tests/`` and stores approval data as JSON, so
        a pruned entry's ``"removed"``/``"added"`` lines read like assertion
        deletions. If the guard judged its own data file, the only way to clear
        a stale entry would be to loosen the registry — the opposite of §10.
        """
        registry_file = "tests/approved_test_changes.json"
        base = self._commit({
            registry_file: json.dumps({"schema": 1, "entries": [{
                "file": self.TEST_FILE,
                "removed": "expect(a).toBe(1)",
                "reason": "stale",
            }]}, indent=2),
        }, "registry with a stale entry")
        head = self._commit({
            registry_file: json.dumps({"schema": 1, "entries": []}, indent=2),
        }, "prune the stale entry")
        self._write_registry([])
        result = self._guard("--base", base, "--head", head)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_local_mode_keeps_uncommitted_check_and_pr_mode_uses_range(self):
        import inspect
        from scripts import guard_test_tampering

        source = inspect.getsource(guard_test_tampering.run_git_diff)
        self.assertIn('"diff", "HEAD"', source, "本地未提交检查必须保留")
        self.assertIn('f"{base}..{head}"', source, "PR 必须检查 base..head 的提交差异")


if __name__ == "__main__":
    unittest.main()
