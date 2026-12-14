# Add a department to the office
When: the user wants a new kind of worker (a department) in the office, or a route does not fit any existing department.
Projects: all
Checked: 2026-12-14
Tags: #office #vault

## Steps
1. Copy `office/departments/_template.md` to `office/departments/<name>.md` (lowercase, hyphens). Fill every section: Scope, Not in scope, Default worker, Mode, Inputs (paths only), Outputs, Acceptance, Reviewer, Approval needed, Plugin.
2. Add one or more rows to `office/routes.md`: kind, dept (the file name without .md), worker, model/effort, mode, network, max tokens, max minutes, keywords.
3. If the department may deploy, push, publish or spend money, write that under Approval needed; the engine refuses tasks of kind deploy, push, publish and release until the user's words are recorded.
4. Run `V office check`. Fix what it reports.
5. Try `V office routes "<a typical task>"` and confirm the route.

## Traps
- A route whose dept has no charter file fails `check`.
- Keywords are whole words; add the plural only if it differs by more than an s or es.
- Never put secrets or copied vault text into a charter.

## Done when
- `V office check` is clean and a dry run picks the new route.
