# Tag vocabulary
Reuse these tags; do not invent synonyms. Project slugs (projects/<slug>) are tags too. Add a new tag here first, one line: `- name: meaning | ru: Russian name`. Lowercase latin, kebab-case. The `| ru:` part is optional and is shown by the phone app and by `V audit`.
File level: a `Tags: #a #b` line in the first lines of a file (2-4 tags). Section level: put #tag in a heading, and `V find --tag x` returns that section's line range. Line level: #tag at the end of a bullet.

## Areas
- vault: the shared vault itself, its scripts and rules | ru: хранилище
- personal: private life, not a project | ru: личное

## Topics
- hosting: servers, domains, billing | ru: хостинг
- deploy: release, CI/CD, GitHub Actions | ru: деплой
- docker: containers, compose | ru: docker
- database: SQL, migrations, data model | ru: база данных
- backend: server code, APIs | ru: бэкенд
- frontend: web UI, CSS, JavaScript | ru: фронтенд
- design: visual design, brand, layout | ru: дизайн
- docs: reports, documents, presentations | ru: документы
- tests: tests, verification, QA | ru: тесты
- security: auth, access, secrets, privacy | ru: безопасность
- performance: speed, load, benchmarks | ru: производительность
- integrations: third-party services and APIs | ru: интеграции

## Kinds (used in me/later.md)
- idea: something that might be worth doing | ru: идея
- decision: a choice the user has not made yet | ru: решение
- buy: something to purchase later | ru: купить
- learn: something to study or try | ru: изучить
- risk: a worry to recheck | ru: риск
- someday: low priority, no date | ru: когда-нибудь

## Projects
Optional Russian names for project slugs, one line each: `- slug: about | ru: название`. A slug not listed here is shown as it is.
