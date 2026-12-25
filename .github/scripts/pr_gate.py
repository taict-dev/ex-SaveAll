"""Check pull request evidence offline and apply the result from trusted GitHub Actions code."""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from itertools import chain
from typing import Any


@dataclass
class ChangedFile:
    path: str
    status: str = "modified"
    additions: int = 0
    deletions: int = 0
    patch: str | None = ""


@dataclass
class PullRequest:
    title: str
    body: str
    labels: list[str]
    files: list[ChangedFile]
    commits: list[tuple[str, str]]
    linked_issue_labels: dict[int, list[str]]
    open_pr_count: int = 0
    total_commits: int | None = None
    total_files: int | None = None
    draft: bool = False


TITLE_PATTERN = re.compile(r"^(feat|fix|perf|refactor|docs|test|chore|ci|build)(\([a-z0-9-]+\))?!?: \S")
EMOJI = re.compile(r"[\u20e3\u2600-\u27bf\ufe0f\U0001f1e6-\U0001f1ff\U0001f300-\U0001faff]")
FORBIDDEN_PATH = re.compile(r"^(openspec|\.specify|\.kiro)/")
CREDITS = {
    "Model co-author": re.compile(r"Co-Authored-By:\s*.*\b(?:claude|gpt|codex|gemini|copilot|openai|anthropic|cursor|windsurf|aider)\b", re.I),
    "Claude session trailer": re.compile(r"\bClaude-Session:", re.I),
    "Model generation credit": re.compile(r"(?i:Generated with)\s+.*(?:(?i:\b(?:Claude|Codex|Gemini|Copilot|GPT|ChatGPT|OpenAI|Anthropic)\b)|\bAI\b)"),
}
SECRETS = {
    "Private key": re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----"),
    "GitHub classic token": re.compile(r"\bghp_[A-Za-z0-9]{36}\b"),
    "GitHub fine-grained token": re.compile(r"\bgithub_pat_[A-Za-z0-9_]{22,}\b"),
    "OpenAI API key": re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b"),
    "Google API key": re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    "AWS access key ID": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "Slack token": re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b"),
}
SECTIONS = {
    "Summary": ("summary", "mục tiêu"),
    "Tests": ("tests", "kiểm chứng"),
    "Review": ("review", "đánh giá"),
    "Problem": ("problem", "vấn đề"),
    "Safety": ("safety", "cổng an toàn"),
}
ATTESTATIONS = {
    "production data and secrets": ("dữ liệu production", "production data"),
    "documentation sync (`docs/arch/` and `docs/`)": ("docs/arch/",),
    "no model-credit trailers": ("model-credit",),
}
LABEL_ACCEPTED = "status: accepted"
LABEL_NEEDS_INFO = "status: needs info"
LABEL_NEEDS_REVIEW = "status: needs review"
LABEL_SKIP = "gate: skip"
COMMENT_MARKER = "<!-- pr-gate -->"
MAX_LINKED_ISSUE_LOOKUPS = 10
MAX_COMMENT_LENGTH = 60_000


def title_type(title: str) -> str:
    match = TITLE_PATTERN.match(title)
    return match.group(1) if match else ""


def visible_body(body: str) -> str:
    text = unicodedata.normalize("NFC", body or "")
    return re.sub(r"<!--.*?(?:-->|\Z)|(?P<fence>`{3,}|~{3,}).*?(?:(?P=fence)|\Z)", "", text, flags=re.S)


def parse_evidence(text: str) -> tuple[dict[str, str], set[str]]:
    sections: dict[str, list[str]] = {name: [] for name in SECTIONS}
    checked = set()
    current = None
    for line in text.splitlines():
        heading = re.match(r"^(#{1,2})(?:[ \t]+|$)(.*)", line)
        if heading:
            current = None
            if heading[1] == "##":
                title = heading[2].strip().casefold()
                for name, aliases in SECTIONS.items():
                    if any(title == alias or title.startswith((alias + " ", alias + ":")) for alias in aliases):
                        current = name
                        break
            continue

        # Safety items can follow another section without a heading and cannot serve as its evidence.
        if box := re.match(r"^[ \t]*-[ \t]+\[([xX ])\][ \t]+(.+)", line):
            item = box[2].casefold()
            label = next((name for name, terms in ATTESTATIONS.items() if any(term in item for term in terms)), None)
            if label:
                if box[1] != " ":
                    checked.add(label)
                continue
        if current:
            sections[current].append(line)
    return {name: "\n".join(lines).strip() for name, lines in sections.items()}, checked


def linked_issue_numbers(body: str, repo: str = "") -> list[int]:
    text = visible_body(body)
    numbers = re.findall(r"\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#([1-9][0-9]*)\b", text, re.I)
    if repo:
        numbers.extend(re.findall(rf"https://github\.com/{re.escape(repo)}/issues/([1-9][0-9]*)\b", text, re.I))
    return sorted({int(number) for number in numbers})


def check(pr: PullRequest, *, max_open_prs: int = 5, repo: str = "", require_accepted_issue: bool = True) -> list[str]:
    """Return one message per missing item without contacting GitHub."""
    missing = []
    kind = title_type(pr.title)
    if not kind or EMOJI.search(pr.title):
        missing.append("**Title**: use a conventional title such as `fix(api): handle empty results` without emoji.")
    if max_open_prs < 1:
        missing.append("**MAX_OPEN_PRS**: the limit must be at least 1.")
    elif pr.open_pr_count > max_open_prs:
        missing.append(f"**Open PR count**: {pr.open_pr_count} exceeds the limit of {max_open_prs}.")

    if pr.total_commits is not None and pr.total_commits > len(pr.commits):
        missing.append(f"**Commit scan**: PR commit count exceeds the API scan limit ({len(pr.commits)}/{pr.total_commits} scanned).")
    if pr.total_files is not None and pr.total_files > len(pr.files):
        missing.append(f"**File scan**: PR file count exceeds the API scan limit ({len(pr.files)}/{pr.total_files} scanned).")

    messages = ((f"Commit {sha}", msg) for sha, msg in pr.commits)
    for source, message in chain([("PR body", pr.body or "")], messages):
        for label, pattern in CREDITS.items():
            if pattern.search(message):
                missing.append(f"**{source}**: {label}.")

    for changed in pr.files:
        path = changed.path.replace("\n", "\\n").replace("\r", "\\r").replace("`", "&#96;")
        if FORBIDDEN_PATH.match(path):
            missing.append(f"**Scope**: remove `{path}` from the PR. Root planning folders are forbidden.")
        if changed.status == "removed":
            continue
        if not changed.patch:
            if changed.additions > 0:
                missing.append(f"**Secret scan**: `{path}` has no diff patch available to scan.")
            continue
        added = "\n".join(line for line in changed.patch.split("\n") if line.startswith("+") and not line.startswith("+++"))
        for label, pattern in SECRETS.items():
            if pattern.search(added):
                missing.append(f"**Secret scan**: `{path}` — {label}.")

    sections, checked = parse_evidence(visible_body(pr.body))
    for name in ("Summary", "Tests", "Review"):
        if not sections[name]:
            missing.append(f"**{name}**: the `## {name}` section is missing or empty.")

    issues = linked_issue_numbers(pr.body, repo)
    if not issues and len(sections["Problem"]) < 80:
        missing.append("**Problem**: describe the problem in at least 80 characters under `## Problem` or link an issue with `Closes #123`.")
    if kind == "feat" and require_accepted_issue:
        if not any(LABEL_ACCEPTED in pr.linked_issue_labels.get(number, []) for number in issues):
            missing.append(f"**Issue first**: link a feature issue labeled `{LABEL_ACCEPTED}`.")

    if sections["Tests"] and not re.search(r"\bPASS\b", sections["Tests"], re.I):
        missing.append("**Tests**: include the checks you ran and their `PASS` results.")
    if sections["Review"] and sum(bool(line.strip()) for line in sections["Review"].splitlines()) < 2:
        missing.append("**Review**: use at least two lines to document independent clean-context reviews and how you resolved each finding.")

    for label in ATTESTATIONS:
        if label not in checked:
            missing.append(f"**Safety**: check the item for {label}.")
    return missing


class GitHub:
    def __init__(self, repository: str, token: str):
        self.base_url = f"https://api.github.com/repos/{repository}"
        self.headers = {"Accept": "application/vnd.github+json", "Content-Type": "application/json"}
        if token:
            self.headers["Authorization"] = f"Bearer {token}"

    def request(self, method: str, path: str, payload: dict | None = None) -> Any:
        url = "https://api.github.com/graphql" if path == "/graphql" else self.base_url + path
        data = json.dumps(payload).encode() if payload is not None else None
        request = urllib.request.Request(url, data=data, headers=self.headers, method=method)
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    content = response.read()
                    return json.loads(content) if content else None
            except urllib.error.HTTPError as error:
                if not 500 <= error.code < 600 or attempt == 2:
                    raise
                time.sleep(2**attempt)

    def paged(self, path: str, *, key: str | None = None) -> Iterator[dict]:
        separator = "&" if "?" in path else "?"
        page = 1
        while True:
            batch = self.request("GET", f"{path}{separator}per_page=100&page={page}")
            if key:
                batch = batch[key]
            yield from batch
            if len(batch) < 100:
                return
            page += 1


def label_names(raw: dict) -> list[str]:
    return [label["name"] for label in raw["labels"]]


def is_exempt(raw: dict, labels: list[str]) -> bool:
    return LABEL_SKIP in labels or raw["user"]["type"] == "Bot"


def count_open_prs(pulls: Iterable[dict]) -> int:
    return sum(pr["user"]["type"] != "Bot" for pr in pulls)


def load_pull_request(github: GitHub, number: int, *, repo: str = "", open_pr_count: int | None = None) -> tuple[dict, PullRequest | None]:
    path = f"/pulls/{number}"
    raw = github.request("GET", path)
    labels = label_names(raw)
    if raw["state"] != "open" or is_exempt(raw, labels):
        return raw, None
    if open_pr_count is None:
        open_pr_count = count_open_prs(github.paged("/pulls?state=open"))

    body = raw.get("body") or ""
    issue_labels = {}
    if title_type(raw["title"]) == "feat":
        for issue_number in linked_issue_numbers(body, repo)[:MAX_LINKED_ISSUE_LOOKUPS]:
            try:
                issue = github.request("GET", f"/issues/{issue_number}")
            except urllib.error.HTTPError as error:
                if error.code not in (404, 410):
                    raise
                issue_labels[issue_number] = []
                continue
            if "pull_request" not in issue:
                issue_labels[issue_number] = label_names(issue)

    return raw, PullRequest(
        title=raw["title"],
        body=body,
        labels=labels,
        files=[
            ChangedFile(item["filename"], item["status"], item["additions"], item["deletions"], item.get("patch"))
            for item in github.paged(f"{path}/files")
        ],
        commits=[(item["sha"], item["commit"]["message"]) for item in github.paged(f"{path}/commits")],
        linked_issue_labels=issue_labels,
        open_pr_count=open_pr_count,
        total_commits=raw["commits"],
        total_files=raw["changed_files"],
        draft=raw["draft"],
    )


def render_comment(missing: list[str]) -> str:
    if not missing:
        return f"{COMMENT_MARKER}\n**PR gate: ready for review.**"
    header = f"{COMMENT_MARKER}\n**PR gate: changes needed.**\n\n"
    footer = "\nEdit the description or push changes to run the gate again."
    notice = "- ... and {} more items (truncated).\n"
    remaining = MAX_COMMENT_LENGTH - len(header) - len(footer) - len(notice.format(len(missing)))
    items = []
    for item in missing:
        line = f"- [ ] {item}\n"
        if len(line) >= remaining:
            items.append(notice.format(len(missing) - len(items)))
            break
        items.append(line)
        remaining -= len(line)
    return header + "".join(items) + footer


def upsert_comment(github: GitHub, number: int, text: str) -> None:
    path = f"/issues/{number}/comments"
    for comment in github.paged(path):
        body = comment.get("body") or ""
        if body.startswith(COMMENT_MARKER) and comment["user"]["login"] == "github-actions[bot]":
            if body != text:
                github.request("PATCH", f"/issues/comments/{comment['id']}", {"body": text})
            return
    github.request("POST", path, {"body": text})


def remove_label(github: GitHub, number: int, labels: list[str], label: str) -> None:
    if label not in labels:
        return
    try:
        github.request("DELETE", f"/issues/{number}/labels/{urllib.parse.quote(label, safe='')}")
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise


def update_labels(github: GitHub, number: int, labels: list[str], ready: bool) -> None:
    wanted, obsolete = (LABEL_NEEDS_REVIEW, LABEL_NEEDS_INFO) if ready else (LABEL_NEEDS_INFO, LABEL_NEEDS_REVIEW)
    remove_label(github, number, labels, obsolete)
    if wanted not in labels:
        github.request("POST", f"/issues/{number}/labels", {"labels": [wanted]})


def convert_to_draft(github: GitHub, node_id: str) -> None:
    query = "mutation($id: ID!) { convertPullRequestToDraft(input: {pullRequestId: $id}) { pullRequest { isDraft } } }"
    result = github.request("POST", "/graphql", {"query": query, "variables": {"id": node_id}})
    if result.get("errors") or not result["data"]["convertPullRequestToDraft"]["pullRequest"]["isDraft"]:
        raise RuntimeError("GitHub could not convert the pull request to draft.")


def run_gate(
    github: GitHub,
    number: int,
    *,
    enforce: bool,
    dry_run: bool = False,
    repo: str = "",
    open_pr_count: int | None = None,
) -> bool:
    raw, pr = load_pull_request(github, number, repo=repo, open_pr_count=open_pr_count)
    if pr is None:
        labels = label_names(raw)
        if raw["state"] == "open" and not dry_run and LABEL_SKIP in labels and LABEL_NEEDS_INFO in labels:
            remove_label(github, number, labels, LABEL_NEEDS_INFO)
        print(f"#{number}: {raw['state'] if raw['state'] != 'open' else 'exempt'}")
        return True

    missing = check(
        pr,
        max_open_prs=int(os.getenv("MAX_OPEN_PRS", "5")),
        repo=repo,
        require_accepted_issue=os.getenv("REQUIRE_ACCEPTED_ISSUE", "1") != "0",
    )
    if missing:
        print(f"#{number}: not ready for review")
        for item in missing:
            print(f"- {item}")
    else:
        print(f"#{number}: ready for review")

    if not dry_run:
        upsert_comment(github, number, render_comment(missing))
        update_labels(github, number, pr.labels, ready=not missing)
        if missing and enforce and not pr.draft:
            convert_to_draft(github, raw["node_id"])
        if not missing and not enforce:
            rerun_failed_gate(github, raw)
    return not missing


def rerun_failed_gate(github: GitHub, raw: dict) -> None:
    # A pull_request_target run can have the base SHA, so the workflow names each run with the PR head.
    name = f"PR Gate #{raw['number']} @ {raw['head']['sha']}"
    runs = github.request("GET", "/actions/workflows/pr-gate.yml/runs?event=pull_request_target&per_page=100")
    for run in runs["workflow_runs"]:
        linked = any(
            pr["number"] == raw["number"] and pr["head"]["sha"] == raw["head"]["sha"]
            for pr in run.get("pull_requests") or []
        )
        if run.get("display_title") != name and not linked:
            continue
        if run["conclusion"] == "failure":
            github.request("POST", f"/actions/runs/{run['id']}/rerun")
            print(f"#{raw['number']}: requested rerun of gate {run['id']}")
        return


def sweep(github: GitHub, issue_number: int | None, *, repo: str = "") -> int:
    pulls = list(github.paged("/pulls?state=open"))
    open_pr_count = count_open_prs(pulls)
    failed = False
    for raw in pulls:
        if is_exempt(raw, label_names(raw)):
            continue
        if issue_number is not None and issue_number not in linked_issue_numbers(raw.get("body") or "", repo):
            continue
        try:
            run_gate(github, raw["number"], enforce=False, repo=repo, open_pr_count=open_pr_count)
        except (OSError, RuntimeError, ValueError) as error:
            print(f"::error::PR #{raw['number']}: {error}")
            failed = True
    return int(failed)


REPOSITORY = r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+"


def origin_repository() -> str:
    origin = subprocess.run(["git", "remote", "get-url", "origin"], capture_output=True, text=True)
    match = re.fullmatch(rf"(?:https://|ssh://git@|git@)github\.com[:/]({REPOSITORY})", origin.stdout.strip().rstrip("/"), re.I)
    return match[1].removesuffix(".git") if match else ""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", metavar="PR", help="report a PR number or URL without changing GitHub")
    parser.add_argument("--repo", metavar="OWNER/NAME", help="repository for a local dry run")
    args = parser.parse_args()
    repo = os.getenv("GITHUB_REPOSITORY", "")
    token = os.getenv("GITHUB_TOKEN", "")
    if args.dry_run is not None:
        match = re.fullmatch(rf"(?:https://github\.com/({REPOSITORY})/pull/)?([1-9][0-9]*)/?", args.dry_run, re.I)
        if not match:
            parser.error("expected a PR number or GitHub pull request URL")
        if args.repo and match[1] and args.repo.casefold() != match[1].casefold():
            parser.error("--repo does not match the PR URL")
        repo = args.repo or match[1] or repo or origin_repository()
        if not re.fullmatch(REPOSITORY, repo):
            parser.error("specify --repo owner/name or set GITHUB_REPOSITORY")
        github = GitHub(repo, token)
        return 0 if run_gate(github, int(match[2]), enforce=False, dry_run=True, repo=repo) else 1

    if args.repo or os.getenv("GITHUB_ACTIONS") != "true" or not repo or not token:
        parser.error("writes require GitHub Actions with GITHUB_REPOSITORY and GITHUB_TOKEN. Locally use --dry-run PR.")
    github = GitHub(repo, token)
    if number := os.getenv("PR_NUMBER"):
        return 0 if run_gate(github, int(number), enforce=True, repo=repo) else 1
    issue = os.getenv("ISSUE_NUMBER")
    return sweep(github, int(issue) if issue else None, repo=repo)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(f"PR gate failed: {error}")
