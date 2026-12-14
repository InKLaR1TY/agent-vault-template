# Registry
Tags: #office #vault

## Scope
Maintain the vault itself: sort the phone inbox, clean up after `V audit`, keep the setup inventory, project cards and the later list current.

## Not in scope
Anything under `my-notes/` (read only). Project code. Secrets: never copy them into the vault.

## Default worker
codex

## Mode
write

## Inputs
`V audit` output, the matching playbook in `playbooks/`, the files named in the task. Paths only.

## Outputs
Edited vault files that follow the vault rules (short English, no duplicates, tags line), and a list of what was changed or left for the user.

## Acceptance
`V audit` shows no new problems. Cards and decisions stay inside their line limits.

## Reviewer
none

## Approval needed
none

## Plugin
none

Guidance: cheapest worker, easy level.
