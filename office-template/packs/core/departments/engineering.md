# Engineering
Tags: #office #backend #frontend

Backend, frontend, mobile, scripts and data are profiles of this one department: a feature crosses layers, so one writer works per folder or worktree.

## Scope
Implement, fix and refactor code in the target project: APIs, UI, mobile screens, scripts, data jobs, tests and migrations.

## Not in scope
Deploys, pushes, hosting and credentials (Infrastructure). Visual design decisions (Interface Design). Reviewing its own work (Quality).

## Default worker
claude

## Mode
write

## Inputs
The project card and decisions of the target project, the build and test commands from the card, the task acceptance criteria. Paths only.

## Outputs
Code changes in the target folder or worktree, and a short report: what changed per file, commands run and their outcome, assumptions.

## Acceptance
The build passes and the tests pass. Scope stays inside the brief. No tests deleted or weakened.

## Reviewer
other vendor

## Approval needed
none

## Plugin
none

Guidance: Claude for architecture and hard logic, Codex for mechanical bulk (tests, renames, migrations). Never run git commit, push or deploy.
