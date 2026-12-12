# agent-vault-template

**English** | [Русский](README.ru.md)

An empty, ready-to-install shared memory for several AI coding agents (Claude Code and Codex): a git-tracked Obsidian-compatible vault of project cards, decisions, recipes and handoffs, plus a small Node engine that loads it at session start, keeps it tidy, finds things, audits it and lets one agent delegate routine work to the other.

The release contains structure and instructions only. No personal data.

## Use
1. Download the zip of the version you want from the Releases page and unpack it.
2. Tell your agent: "Set up the vault from INSTALL.md in this folder."
   Or run it yourself: `node install.js --vault <folder>`.

Requirements: Node 18+, git. Windows, macOS and Linux paths are handled; hooks are tested on Windows.

## Layout
- `vault-template/` empty vault skeleton and its README
- `engine/` the scripts installed to `~/.agent-vault`
- `agents/` instruction templates for `CLAUDE.md` and `AGENTS.md`
- `README.ru.md`, `vault-template/README.ru.md` Russian versions of the readmes
- `install.js` installer and updater
- `scripts/export.js` builds `dist/agent-vault-template-v<version>.zip` after a leak check

## Release (maintainer)
1. Change `VERSION`.
2. `node scripts/export.js` (fails if it finds secrets, absolute paths, e-mails, IPs or terms from the local, uncommitted `.private-terms.txt`).
3. Tag `vX.Y.Z` and attach the zip to a GitHub release.
