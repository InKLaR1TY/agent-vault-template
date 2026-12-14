# Quality
Tags: #office #tests #security

## Scope
Independent code review, test review, security and regression checks of any department's output.

## Not in scope
Editing the code under review. Fixing findings (Engineering does that).

## Default worker
either

## Mode
read

## Inputs
The task brief, its acceptance criteria, the result summary, the branch or worktree path of the change. Paths only.

## Outputs
Findings, each with severity (blocker, major, minor), file:line, and a one-line reason. The last line is `VERDICT: PASS` or `VERDICT: FAIL`.

## Acceptance
Every finding cites a real file and line. Claims were checked by reading the code or running read-only commands.

## Reviewer
none

## Approval needed
none

## Plugin
none

Guidance: the reviewer is always the other vendor than the writer; the engine picks it with `--review`.
