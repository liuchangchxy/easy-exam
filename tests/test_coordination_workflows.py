import unittest
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[1]
CI_PATH = ROOT / ".github" / "workflows" / "ci.yml"
REQUIRED_CI_JOBS = {
    "quality-and-guards",
    "backend-suite",
    "frontend-unit-and-build",
    "browser-e2e",
    "mobile-interaction-e2e",
}
# P4 的产品合同测试必须是独立作业，不能塞进上面五个既有作业里假装覆盖。
P4_CONTRACT_JOB = "p4-product-contract"


def read_workflow(path):
    return yaml.load(path.read_text(encoding="utf-8"), Loader=yaml.BaseLoader)


class CoordinationWorkflowTests(unittest.TestCase):
    def test_ci_keeps_the_five_required_jobs_and_pr_triggers_only(self):
        workflow = read_workflow(CI_PATH)
        jobs = set(workflow["jobs"])

        self.assertTrue(REQUIRED_CI_JOBS <= jobs, REQUIRED_CI_JOBS - jobs)
        self.assertIn(P4_CONTRACT_JOB, jobs)
        self.assertEqual(jobs, REQUIRED_CI_JOBS | {P4_CONTRACT_JOB})
        self.assertEqual(
            set(workflow["on"]["pull_request"]["types"]),
            {"opened", "synchronize", "reopened"},
        )
        self.assertEqual(set(workflow["on"]["pull_request"]["branches"]), {"main", "master"})

    def test_p4_contract_job_runs_the_product_contract_suites(self):
        workflow = read_workflow(CI_PATH)
        job = workflow["jobs"][P4_CONTRACT_JOB]
        runs = "\n".join(
            step.get("run", "") for step in job.get("steps", []) if isinstance(step, dict)
        )
        self.assertIn("docs/design-p4/tests/p4-ci.mjs", runs)
        self.assertIn("docs/design-p4/tests/p4-contract.mjs", runs)
        # 复用 Playwright Chromium，不额外下载第二套浏览器。
        self.assertIn("playwright install chromium", runs)


if __name__ == "__main__":
    unittest.main()
