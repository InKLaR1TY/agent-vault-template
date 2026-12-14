# Install instructions (for the AI agent doing the setup)

Goal: give the user a shared, git-tracked vault that Claude Code and Codex read at session start and update on their own, plus a small engine (`vault.js`) that provides hooks, search, audit and task delegation between agents.

You are given the unpacked release folder (the one containing this file and `install.js`).

## Steps
1. Check prerequisites: `node --version` (18 or newer) and `git --version`. If one is missing, tell the user to install it and stop.
2. Ask the user where the vault should live (any empty or new folder, in the user's home directory or on another drive). Do not choose a folder that already holds unrelated files.
3. Preview: `node install.js --vault "<folder>" --dry-run`. Read the output to the user in one or two lines.
4. Install: `node install.js --vault "<folder>"`. It is idempotent: rerunning it is safe.
5. The installer prints `Verification passed`. If it does not, read the error, fix the cause once, rerun; otherwise report the exact error to the user.
6. Tell the user to restart Claude Code and Codex. Codex asks once to trust the new hooks: the user must approve that themselves.
7. Open a new session in any project folder. The session-start hook should print "Shared vault: <folder>". A project card appears after the first file edit.

## Optional: sync between computers
Ask the user in chat whether they want the vault kept in sync between computers through a PRIVATE GitHub repository. If they do:
1. Say plainly what happens: the whole vault (notes, decisions, pictures) is pushed to a private repository of their GitHub account; GitHub CLI (`gh`) is installed if missing; they log in once in the browser. They may decline any step.
2. Ask separately for permission to install `gh` (only needed if `gh --version` fails) and for permission to log in. Pass `--yes-install-gh` or `--yes-login` only after the user said yes to that exact step.
3. First computer: `node install.js --vault "<folder>" --sync [--sync-repo <name>]` (default repository name `ai-vault`).
4. If the output starts with `LOGIN_REQUIRED`, login is interactive: open the user's own visible terminal, run `gh auth login --web --git-protocol https --hostname github.com`, let the user finish in the browser (never type their credentials), then rerun the same command.
5. Another computer: `node install.js --vault "<new or empty folder>" --sync-join <owner>/<repo>` with the same consent rules.
6. Never make that repository public. The engine disables sync if it finds the repository public. When the user runs the installer by hand it asks these questions itself.
7. Afterwards sessions pull at start and push in the background at the end; `node ~/.agent-vault/vault.js sync status` shows the state, `sync now` forces it.

## Optional: phone inbox
If the user wants to capture notes from an Android phone, sync must be on first. Then run `node install.js --phone` and read its steps to the user. They create the GitHub token themselves and then run `node ~/.agent-vault/vault.js phone-link` in their own terminal (it pastes the token hidden and shows a QR code for the phone); never ask for the token in chat and never run `phone-link` with a token yourself. When the session context says `Phone inbox: N pending`, read the playbook `phone-inbox-sort` and sort the items when the user asks.

## Optional: office add-on
Ask the user in chat whether they want the office: a file-defined layer where a director role routes large tasks to departments and each task runs on Claude Code or Codex (their own subscriptions, no server). Never install it without a clear yes; the default is no.
1. If yes, ask which packs: core and knowledge are always installed with it; product adds Interface Design and Infrastructure; marketing adds Marketing, Creative and Advertising.
2. Run `node install.js --vault "<folder>" --office --office-packs core,knowledge[,product][,marketing]`. Use `--no-office` when the user said no. Rerunning is safe: edited files are never overwritten and later runs can add packs.
3. Tell the user that deploy, push and publish through the office need their explicit words recorded per action (`office approve`), and that logins, payments and final Publish clicks stay with them.
4. Run `node ~/.agent-vault/vault.js office check`. It reports broken routes or charters and which of the plugins marketing-agent-system, creative-agent-system and direct-agent-system are installed.
5. Workers need `claude` and `codex` installed and logged in on that computer. If one is missing the office still works with the other.

## What the installer changes
- Creates the vault from `vault-template/` (never overwrites existing files, skips the copy when the folder already is a vault) and runs `git init` there.
- Copies `engine/` to `~/.agent-vault/` (`--engine <dir>` to change) and writes `config.json` with the vault path. Existing `config.json` settings are kept.
- With `--sync`: creates the private repository, writes a minimal `.gitignore` (only `.obsidian/workspace*.json` and `_system/paths.local.json`) and `.gitattributes` (`*.md merge=union`), moves project folder paths to the machine-local `_system/paths.local.json`, and pushes everything else.
- Merges three hooks into `~/.claude/settings.json` and `~/.codex/hooks.json`. Other settings stay; a `.bak-agent-vault-<time>` backup is written before each change.
- With `--office`: copies `office-template/` into `<vault>/office/` and two playbooks into `playbooks/`, adds the `office` tag to `_system/tags.md`, and adds one line about it to the managed instruction block.
- Adds a managed block to `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md` (between `agent-vault:start` and `agent-vault:end`). A file that already has a hand-written "Shared vault" section is left alone.

## Update
Download the newer release, unpack, run `node install.js --vault "<same folder>"` again. Engine and instruction block are replaced; vault data is not touched. `node install.js --status` shows installed and package versions and whether a newer release exists (`--check-update` for that alone).

## Another agent (Gemini CLI, Cursor, others)
No hooks are available for them. Put this in that tool's rules file: read `<vault>/me/profile.md` and the matching `projects/<slug>/card.md` at the start, update them as `agents/AGENTS.md.template` describes, and run `node ~/.agent-vault/vault.js context` for the overview.

## Rules
- Never put passwords, tokens or keys into the vault.
- Do not delete or edit anything in `my-notes/`.
- Do not push the vault to a public repository: it will hold personal notes.
