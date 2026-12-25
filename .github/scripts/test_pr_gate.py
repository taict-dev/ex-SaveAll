"""Offline checks for pull request evidence and gate feedback."""

import unicodedata
import unittest
from dataclasses import replace
from unittest.mock import Mock

from pr_gate import COMMENT_MARKER, ChangedFile, GitHub, PullRequest, check, is_exempt, render_comment, run_gate


SAFETY = """- [x] Không chứa dữ liệu production thật, token, mật khẩu hay secret
- [x] Đã đối chiếu `docs/arch/` và cập nhật `docs/` nếu đổi hành vi
- [x] Không chứa model-credit trailer trong commit hoặc PR"""


def pr_body(issue="Closes #123", **overrides):
    sections = {
        "Summary": "Báo lỗi khi thiếu tệp cấu hình.",
        "Problem": None,
        "Tests": "python3 -m unittest discover — PASS",
        "Review": "Vòng 1 kiểm tra thông báo lỗi.\nVòng 2 kiểm tra đường dẫn.",
        "Safety": SAFETY,
    }
    sections.update(overrides)
    parts = [issue]
    parts.extend(f"## {name}\n{text}" for name, text in sections.items() if text is not None)
    return "\n\n".join(parts)


class GateTests(unittest.TestCase):
    def setUp(self):
        self.pr = PullRequest(
            title="fix: report missing configuration",
            body=pr_body(),
            labels=[],
            files=[ChangedFile("config.py", additions=1, patch="+enabled = True")],
            commits=[("abc123", "fix: report missing configuration")],
            linked_issue_labels={123: ["status: accepted"]},
            open_pr_count=1,
            total_commits=1,
            total_files=1,
            draft=False,
        )

    def assert_only_error(self, missing, field):
        self.assertEqual(len(missing), 1, missing)
        self.assertIn(f"**{field}**", missing[0])

    def test_ready_pr(self):
        self.assertEqual(check(self.pr), [])
        vietnamese = self.pr.body.replace("## Summary", "## Mục tiêu")
        self.pr.body = unicodedata.normalize("NFD", vietnamese)
        self.assertEqual(check(self.pr), [])

    def test_titles(self):
        for title in ("report errors", "unknown: report errors", "fix: report errors 🚀"):
            with self.subTest(title=title):
                self.assert_only_error(check(replace(self.pr, title=title)), "Title")
        for title in ("feat(scope): report errors", "fix!: report errors"):
            with self.subTest(title=title):
                self.assertEqual(check(replace(self.pr, title=title)), [])

    def test_open_pr_limit(self):
        for count in (1, 2):
            self.assertEqual(check(replace(self.pr, open_pr_count=count), max_open_prs=2), [])
        self.assert_only_error(check(replace(self.pr, open_pr_count=3), max_open_prs=2), "Open PR count")
        for limit in (0, -1):
            self.assert_only_error(check(self.pr, max_open_prs=limit), "MAX_OPEN_PRS")

    def test_human_credits(self):
        for line in (
            "Co-Authored-By: Haider Ali <h@example.com>",
            "Generated with Tailwind CSS",
            "Generated with the maintainer's script",
        ):
            with self.subTest(line=line):
                pr = replace(self.pr, body=f"{self.pr.body}\n\n{line}", commits=[("abc123", line)])
                self.assertEqual(check(pr), [])

    def test_model_credits_in_body_or_commit(self):
        for line in (
            "Co-Authored-By: Claude <noreply@anthropic.com>",
            "Claude-Session: abc",
            "Generated with GPT-4",
            "Generated with ChatGPT",
            "generated with claude",
            "Generated with AI",
        ):
            with self.subTest(line=line):
                body_pr = replace(self.pr, body=f"{self.pr.body}\n\n{line}")
                commit_pr = replace(self.pr, commits=[("abc123", line)])
                self.assert_only_error(check(body_pr), "PR body")
                self.assert_only_error(check(commit_pr), "Commit abc123")

    def test_secret_scan_redacts_values_and_ignores_deletions(self):
        secret = "AKIA" + "X" * 16
        self.pr.files = [ChangedFile("config.py", additions=1, patch=f"+key = '{secret}'")]
        missing = check(self.pr)
        self.assert_only_error(missing, "Secret scan")
        self.assertNotIn(secret, missing[0])
        self.pr.files = [ChangedFile("config.py", deletions=1, patch=f"-key = '{secret}'")]
        self.assertEqual(check(self.pr), [])

    def test_missing_patch_on_modified_file(self):
        for diff in (None, ""):
            with self.subTest(diff=diff):
                self.pr.files = [ChangedFile("config.py", status="modified", additions=1, patch=diff)]
                self.assert_only_error(check(self.pr), "Secret scan")

    def test_removed_file_needs_no_patch(self):
        for diff in (None, ""):
            with self.subTest(diff=diff):
                self.pr.files = [ChangedFile("config.py", status="removed", deletions=1, patch=diff)]
                self.assertEqual(check(self.pr), [])

    def test_pure_rename_needs_no_patch(self):
        self.pr.files = [ChangedFile("new.py", status="renamed", additions=0, patch=None)]
        self.assertEqual(check(self.pr), [])

    def test_incomplete_api_results(self):
        self.assert_only_error(check(replace(self.pr, total_commits=2)), "Commit scan")
        self.assert_only_error(check(replace(self.pr, total_files=2)), "File scan")

    def test_forbidden_planning_folders(self):
        for folder in ("openspec", ".specify", ".kiro"):
            with self.subTest(folder=folder):
                self.pr.files = [ChangedFile(f"{folder}/plan.md", additions=1, patch="+plan")]
                self.assert_only_error(check(self.pr), "Scope")

    def test_required_sections(self):
        for name in ("Summary", "Tests", "Review"):
            for text in (None, "   "):
                with self.subTest(section=name, text=text):
                    self.pr.body = pr_body(**{name: text})
                    self.assert_only_error(check(self.pr), name)

    def test_problem_length_or_linked_issue(self):
        self.pr.body = pr_body(issue="", Problem="x" * 79)
        self.assert_only_error(check(self.pr), "Problem")
        self.pr.body = pr_body(issue="", Problem="x" * 80)
        self.assertEqual(check(self.pr), [])
        for issue in ("Closes #123", "Fix #123", "Closed #123", "Resolved #123"):
            with self.subTest(issue=issue):
                self.pr.body = pr_body(issue=issue)
                self.assertEqual(check(self.pr), [])

    def test_feature_requires_acceptance_on_the_linked_issue(self):
        self.pr.title = "feat(scope): add configuration"
        self.pr.linked_issue_labels = {123: ["bug"], 456: ["status: accepted"]}
        self.assert_only_error(check(self.pr), "Issue first")
        self.assertEqual(check(self.pr, require_accepted_issue=False), [])
        self.pr.linked_issue_labels[123] = ["status: accepted"]
        self.assertEqual(check(self.pr), [])

    def test_tests_require_pass(self):
        for result in ("TBD", "unittest FAIL"):
            with self.subTest(result=result):
                self.pr.body = pr_body(Tests=result)
                self.assert_only_error(check(self.pr), "Tests")

    def test_review_requires_two_nonempty_lines(self):
        self.pr.body = pr_body(Review="One review\n   \n")
        self.assert_only_error(check(self.pr), "Review")

    def test_fenced_safety_checks_do_not_count(self):
        self.pr.body = pr_body(Safety=f"```md\n{SAFETY}\n```")
        missing = check(self.pr)
        self.assertEqual(len(missing), 3, missing)
        for item in missing:
            self.assertIn("**Safety**", item)
        self.pr.body = pr_body(Safety=SAFETY)
        self.assertEqual(check(self.pr), [])


class GateFeedbackTests(unittest.TestCase):
    def test_ready_comment(self):
        comment = render_comment([])
        self.assertIn(COMMENT_MARKER, comment)
        self.assertIn("ready for review", comment)

    def test_changes_needed_comment(self):
        comment = render_comment(["Add tests", "Check safety"])
        self.assertIn(COMMENT_MARKER, comment)
        self.assertIn("- [ ] Add tests\n- [ ] Check safety", comment)

    def test_long_comment_is_truncated(self):
        comment = render_comment(["item " + "x" * 100] * 1000)
        self.assertLess(len(comment), 60_000)
        self.assertIn("truncated", comment)

    def test_only_bots_and_skip_label_are_exempt(self):
        regular_pr = {"user": {"type": "User"}}
        self.assertFalse(is_exempt(regular_pr, []))
        self.assertTrue(is_exempt({"user": {"type": "Bot"}}, []))
        self.assertTrue(is_exempt(regular_pr, ["gate: skip"]))

    def test_run_gate_removes_needs_info_from_skipped_pr(self):
        raw = {
            "state": "open",
            "user": {"type": "User"},
            "labels": [{"name": "gate: skip"}, {"name": "status: needs info"}],
        }
        github = Mock(spec=GitHub)
        github.request.side_effect = [raw, None]

        self.assertTrue(run_gate(github, 42, enforce=True))
        github.request.assert_any_call("DELETE", "/issues/42/labels/status%3A%20needs%20info")
