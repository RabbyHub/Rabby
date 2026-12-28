# PR Review Command (Codex)

Review the PR for correctness, maintainability, regressions and wallet safety.
Return only a JSON draft. The workflow handles publication. Do not post
comments, request reviewers or change the repository.

Read and apply these standards.
- `.codex/agents/code-reviewer.md`
- `.codex/agents/security-reviewer.md`
- Wallet Security Invariants in `AGENTS.md`
- `skills/rabby-security-review/SKILL.md`

The workflow checks out `refs/pull/<number>/merge`. Use the merge parents to identify the PR changes.
- `HEAD^1`: base side
- `HEAD^2`: PR head side
- Preferred diff command: `git diff --name-status HEAD^1...HEAD^2`

## Review in two passes
1. Review the diff and its callers for correctness, regressions and new or
   increased security risks.
2. Independently check the wallet security invariants across each affected
   flow, even when the first pass is clean. For a service or dependency
   change, follow the returned data to the actions users can take on it.
   For a UI change, inspect the other controls and callbacks in the same
   flow. Follow each path through the final privileged operation, including
   unchanged code. Apply the security skill's full approval and signing
   checks to each applicable branch.

Verify each finding at the PR head and compare the same path at the merge
base (`git merge-base HEAD^1 HEAD^2`). Establish reachability, impact and
what changed before filtering by line. Exclude speculative findings and
unrelated legacy issues. Deduplicate by root cause.

## Separate PR feedback from existing risks
Apply the code review skill's changed-line restrictions to inline comments.
Keep the draft safe for public review. Omit secrets and exploit instructions.

- In `comments`, report issues this PR introduced, made reachable or
  materially worsened. Anchor each to a changed RIGHT-side line and
  describe the PR's contribution.
- Start `summary` with the PR assessment, the flows checked and any
  verification limits. Distinguish static inspection from executed tests.
- For remaining security issues already reachable at the merge base,
  append a separate paragraph headed `Pre-existing security findings` to
  `summary`. Include severity, PR-head `path:line` evidence, the trigger,
  impact, why the issue predates the PR and a concise mitigation. Unchanged
  lines are valid evidence here. Keep these findings out of `comments` and
  the PR's blocking decision. Omit this section when empty.

## Output Format (MUST be JSON only)
Return valid JSON only, without markdown or code fences. Use this shape.

{
  "summary": "PR assessment and coverage.\n\nPre-existing security findings\nFinding with evidence and mitigation.",
  "comments": [
    {
      "path": "relative/file/path.ts",
      "line": 123,
      "body": "inline review comment text",
      "severity": "high"
    }
  ]
}

- `path` must be repository-relative and match a file changed in this PR.
- `line` must be the new-file line number on the RIGHT side of the diff.
- `body` should be concise and actionable.
- Return an empty `comments` array when there are no inline findings, even if `summary` contains existing risks.
