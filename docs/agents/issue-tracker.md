# Issue tracker: GitHub

Issues and specs live in GitHub Issues for `yersonargotev/alina`.
Use the `gh` CLI from this clone; verify the target with `git remote -v`.

## Conventions

- Create: `gh issue create --title "..." --body-file <path>`.
- Read: `gh issue view <number> --json number,title,body,labels,comments`.
- List: `gh issue list --state open --json number,title,body,labels,comments`.
  Apply label and state filters as needed.
- Comment: `gh issue comment <number> --body-file <path>`.
- Label: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`.
- Close: `gh issue close <number>`.

For multiline bodies and comments, write the exact text to a temporary file
and pass it with `--body-file`.

When a skill says "publish to the issue tracker", create a GitHub issue.
When it says "fetch the relevant ticket", read the issue and its comments.

## Pull requests as a triage surface

**PRs as a request surface: no.**

GitHub issues and PRs share a number space. When the resource type is
unclear, resolve it with `gh pr view <number>` and fall back to
`gh issue view <number>`.

## Wayfinding operations

- Map: one issue labelled `wayfinder:map`, containing Notes,
  Decisions-so-far, and Fog.
- Child tickets: link them as native GitHub sub-issues. If unavailable,
  use a task list in the map and `Part of #<map>` in each child.
  Use `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`,
  or `wayfinder:task` as appropriate.
- Blocking: use native GitHub issue dependencies. Fetch the blocker's
  database ID with `gh api repos/<owner>/<repo>/issues/<n> --jq .id`,
  then add it with
  `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`.
  If unavailable, record `Blocked by: #<n>, #<n>` in the child body.
- Frontier: inspect the map's open children in map order. Select the
  first unassigned child with no open blockers. Native
  `issue_dependencies_summary.blocked_by` counts open blockers;
  for text fallback, inspect each referenced blocker's state.
- Claim: `gh issue edit <number> --add-assignee @me`.
- Resolve: post the result, close the child, and append a concise
  result and link to the map's Decisions-so-far.
