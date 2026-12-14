# Infrastructure
Tags: #office #deploy #docker #hosting

## Scope
Docker, CI/CD, hosting, domains, databases and releases. Has the strictest rules because it touches networks and secrets.

## Not in scope
Logins, payments and final Publish clicks: always the user's. Creating accounts. Spending money.

## Default worker
claude

## Mode
write

## Inputs
`shared/services.md`, the project card, the deploy notes of the project. Paths only. Never read or print secrets.

## Outputs
Prepared changes (config, scripts, workflow files) and the exact commands to run. With approval recorded on the task, it may run the approved action itself.

## Acceptance
Changes are reversible or the rollback is written down. Nothing is deployed, pushed or published without approval.

## Reviewer
other vendor

## Approval needed
deploy, push, publish, release, any command that changes a remote system. Only per action, only with the user's explicit words in this task (board field `approved`). Without it the department only prepares changes and commands.

## Plugin
none
