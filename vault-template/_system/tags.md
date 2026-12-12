# Tag vocabulary
Reuse these tags; do not invent synonyms. Project slugs (projects/<slug>) are tags too. Add a new tag here first, one line: `- name: meaning`. Lowercase latin, kebab-case.
File level: a `Tags: #a #b` line in the first lines of a file (2-4 tags). Section level: put #tag in a heading, and `V find --tag x` returns that section's line range. Line level: #tag at the end of a bullet.

## Areas
- vault: the shared vault itself, its scripts and rules
- personal: private life, not a project

## Topics
- hosting: servers, domains, billing
- deploy: release, CI/CD, GitHub Actions
- docker: containers, compose
- database: SQL, migrations, data model
- backend: server code, APIs
- frontend: web UI, CSS, JavaScript
- design: visual design, brand, layout
- docs: reports, documents, presentations
- tests: tests, verification, QA
- security: auth, access, secrets, privacy
- performance: speed, load, benchmarks
- integrations: third-party services and APIs

## Kinds (used in me/later.md)
- idea: something that might be worth doing
- decision: a choice the user has not made yet
- buy: something to purchase later
- learn: something to study or try
- risk: a worry to recheck
- someday: low priority, no date
