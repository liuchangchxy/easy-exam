import os
import subprocess
import sys

def main():
    res = subprocess.run(
        ["git", "status", "--porcelain"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace"
    )
    paths = []
    for line in res.stdout.splitlines():
        if not line.strip():
            continue
        p = line[3:].strip()
        if p.startswith('"') and p.endswith('"'):
            p = p[1:-1]
        paths.append(p)

    errors = 0
    checked_count = 0
    for p in paths:
        if os.path.isdir(p):
            for root, dirs, fnames in os.walk(p):
                for fname in fnames:
                    full = os.path.join(root, fname)
                    if any(x in full for x in ["node_modules", ".git", "__pycache__", "dist", ".pytest_cache"]):
                        continue
                    errors += check_file(full)
                    checked_count += 1
        elif os.path.isfile(p):
            errors += check_file(p)
            checked_count += 1

    print(f"Checked {checked_count} modified/untracked files. Total whitespace/EOF errors: {errors}")
    if errors > 0:
        sys.exit(1)

def check_file(file_path):
    errs = 0
    try:
        with open(file_path, "rb") as fp:
            data = fp.read()
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            return 0
        # CI 的第二步 `git diff --check` 把新增行行尾的 `\r` 判为 trailing
        # whitespace。本脚本若在测试前先 rstrip("\r\n")，就永远看不到 CRLF，
        # 于是本地全绿而 CI 变红（PR #100 的 5d51e59 就是这样失败的）。
        # 对已修改文件直接按字节检出 CRLF，与 CI 的判据对齐。
        if b"\r\n" in data:
            crlf_lines = data.count(b"\r\n")
            print(f"CRLF line endings in {file_path} ({crlf_lines} lines); store the file as LF")
            errs += 1
        lines = text.splitlines(keepends=True)
        for idx, l in enumerate(lines, 1):
            s = l.rstrip("\r\n")
            if s != s.rstrip(" \t"):
                print(f"Trailing whitespace in {file_path}:{idx}")
                errs += 1
        if text and not text.endswith("\n"):
            print(f"Missing EOF newline in {file_path}")
            errs += 1
    except Exception as ex:
        print(f"Failed to check {file_path}: {ex}")
    return errs

if __name__ == "__main__":
    main()
