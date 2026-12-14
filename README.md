# agent-vault-template

**English** | [Русский](README.ru.md)

An empty, ready-to-install shared memory for several AI coding agents (Claude Code and Codex): a git-tracked Obsidian-compatible vault of project cards, decisions, recipes and handoffs, plus a small Node engine that loads it at session start, keeps it tidy, finds things, audits it and lets one agent delegate routine work to the other.

The release contains structure and instructions only. No personal data.

## Use
1. Download the zip of the version you want from the Releases page and unpack it.
2. Tell your agent: "Set up the vault from INSTALL.md in this folder."
   Or run it yourself: `node install.js --vault <folder>`.

Requirements: Node 18+, git. Windows, macOS and Linux paths are handled; hooks are tested on Windows.

## What the engine gives you
- Session-start hook: profile, project card, recipes, notes and tasks are loaded automatically.
- `vault.js find`, `audit`, `last`, `delegate`, `finish`: search, review, read the other agent's last session, hand work to it.
- `vault.js find --tag`, `tags`, `later`: tags on notes and a list of postponed ideas and decisions.
- `vault.js sync`: pull and push of the vault through a private repository.
- `vault.js stats`: how many characters and tokens the vault costs per session, which files are biggest or over their limits.
- Secret guard: if an agent writes something that looks like a key or password into the vault, it is warned at once (the value itself is never printed).
- `node install.js --status` or `--check-update` tells you when a newer release exists (set `AGENT_VAULT_NO_NETWORK=1` to disable).

## Sync between computers
Keep one vault on several computers through a private GitHub repository.
- First computer: `node install.js --vault <folder> --sync`. The installer asks permission before installing GitHub CLI (`gh`) and before logging you in, creates a private repository `ai-vault`, and pushes the whole vault. Pictures and notes included, nothing is ignored except two per-computer files.
- Another computer: `node install.js --vault <new folder> --sync-join <owner>/ai-vault`.
- A session start pulls changes, the end of a session pushes in the background. If the network is down, work goes on locally and the agent sees a short warning.
- Project folders live at different paths on each computer, so the paths are kept in `_system/paths.local.json`, which is never synced. Open a project folder with the same name on the new computer and it reconnects to its existing notes.
- Markdown files merge with the `union` strategy: two edits to the same file are both kept, so you may need to tidy a duplicated line.
- If the repository turns out to be public, sync switches itself off.
- Commands: `node ~/.agent-vault/vault.js sync status|now|pull|push|off`.

## Phone inbox
Capture notes on an Android phone and let your agents sort them on the computer.
- A small offline-first web app (`phone-app/`, installed from the browser as a PWA) takes text, voice recordings, handwriting, photos, files and things shared from other apps, with tags from your vault.
- Each note is one commit in your private vault repository, folder `inbox/phone/`. It needs sync (`--sync`) and a fine-grained GitHub token that can only write to that repository.
- On the computer a session start shows `Phone inbox: N pending`. Ask an agent to "sort the inbox": it files items into projects, `later` and `me/` by their tags (recipe `phone-inbox-sort`), then removes them.
- `node install.js --phone` prints the setup steps, then `vault.js phone-link` shows a QR code that fills in the repository and token on the phone for you. Details: [phone-app/README.md](phone-app/README.md).
- Tag names can have Russian translations in `_system/tags.md` (`- name: meaning | ru: название`); the phone shows them in the language you choose.

## Office add-on (optional)
A file-defined office on top of the vault, for large tasks. A director role (`office/director.md`, any model can take it) routes work to departments, and each task runs on Claude Code or Codex with your own subscriptions. The vault stays the library; the office is the process: routes, a task board, a cost log. Files only: no server, no daemon, no database, no npm dependencies (the closest alternatives are server applications).
- Install on request only: `node install.js --vault <folder> --office [--office-packs core,product,marketing,knowledge]`, or `--no-office`. An interactive run asks. Packs: core (Engineering, Quality, Registry) and knowledge (Research and Documents) always come with the office; product adds Interface Design and Infrastructure; marketing adds Marketing, Creative and Advertising. An agent installing from INSTALL.md must ask first.
- `vault.js office routes "<text>"` is a dry run of the routing; `new`, `board`, `check`, `cost`, `dispatch`, `status`, `result`, `cancel`, `approve`, `done`, `finish` run the process. Details and rules: `office/README.md` in your vault after install (source: [office-template/office/README.md](office-template/office/README.md)).
- The engine calls `claude -p` and `codex exec` directly, never with dangerous bypass flags, with a token and minute budget per task, one writer per folder (or a git worktree), and a log per computer. Deploy, push and publish need the user's recorded words for each action; logins, payments and final Publish clicks always stay with you.

## Layout
- `vault-template/` empty vault skeleton and its README
- `engine/` the scripts installed to `~/.agent-vault`
- `agents/` instruction templates for `CLAUDE.md` and `AGENTS.md`
- `README.ru.md`, `vault-template/README.ru.md` Russian versions of the readmes
- `install.js` installer and updater
- `scripts/leakcheck.js`, `.githooks/pre-push` leak check and push guard
- `phone-app/` the phone capture app and its tests
- `office-template/` the optional office skeleton (director, routes, charters, playbooks), copied only on request
- `tests/` installer and engine tests (`npm test`)
- `scripts/export.js` builds `dist/agent-vault-template-v<version>.zip` after a leak check
