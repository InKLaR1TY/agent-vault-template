# Phone inbox

**English** | [Русский](README.ru.md)

A plain, fast, offline-first notes app for Android Chrome. You capture text, voice, sketches, photos and files with tags, and the app writes each note as a folder into `inbox/phone/` of your vault repository on GitHub. On the computer an agent sorts the inbox into your projects and notes.

There is no server, no build step and no dependencies: static files served by GitHub Pages.

## Install on Android

1. Open `https://<owner>.github.io/<repo>/` (the Pages address of this repository) in Chrome.
2. Menu, then "Install app" or "Add to Home screen".
3. Open the app. On first run it opens Settings.

## Create an access token

1. GitHub, Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token.
2. Repository access: only the vault repository.
3. Permissions: Contents, Read and write. Nothing else.
4. Set an expiry date.
5. Paste the token into the app Settings together with `owner/name` of the repository, press Save settings, then Check connection.

Security: the token can write to any file in that repository. It is stored only in the browser storage of the phone and is sent only to api.github.com. The app never shows it again after saving. If the phone is lost, revoke the token on GitHub. "Forget token" removes it from the phone.

## Using the app

- Note: type in the big field; the field grows with the text. Save puts the note in the queue and sends it in the background. Empty notes are refused. Unsent input is kept as a draft and restored after a reload.
- Tags: search by Russian or English name, recent tags come first. Typing a word that is not a vault tag adds it as a new tag; the sorting agent decides what to do with it. Tag language is a separate setting from the interface language; files always store the English tag.
- Voice: record, pause, stop, listen, keep or discard. Saved as `voice.webm` or `voice.m4a`. The setting "Draft text while recording" adds a rough speech-recognition draft to the text when the browser supports it.
- Sketch: full-screen canvas for finger, stylus or mouse, three colors, three widths, undo, redo, clear. Saved as `sketch.png` and `sketch.svg`.
- Photo: opens the camera. File: any files, several at once. Photos larger than 2048 px are scaled down and saved as JPEG; small images are kept as they are.
- Share: in another app choose Share, then this app. Title, text and link become the note text; shared files become attachments.
- Queue: every note with status (queued, sending, sent, error), retry, remove and "clear sent". The badge on the tab shows how many are waiting.
- Settings: repository, branch, token, device name, interface language, tag language, theme (light, dark, follow system), voice draft, connection check, refresh tags, app version.

## Offline

Everything works without a connection, including starting the app. Notes wait in the queue and are sent when the browser is online again, when the app is opened, and on a timer with growing delays after errors. Tags come from a saved copy when the repository is not reachable.

## Limits

25 MB per note (a warning appears above 20 MB). This is the GitHub API limit and also keeps the repository small.

## How notes reach the computer

The phone commits to the same branch as your computer. At the next session start the vault pulls them. Tell the agent "sort the inbox", or run `V inbox` to list pending items. After sorting, `V inbox done <id>` removes the folder.

## Troubleshooting

- Bad token: the token was rejected, expired or revoked. Create a new one and save it in Settings.
- Repository not found: check `owner/name` and that the token has access to this repository.
- No write permission: set Contents to Read and write on the token.
- Branch does not exist: fix the branch name in Settings.
- Offline: no connection. Notes stay queued and are retried.
- Too many requests (rate limit): wait; the app retries later.
- Too large: remove the biggest attachment, the limit is 25 MB per note.
- Repository changed during sending: retried automatically.
- Microphone denied: allow the microphone in Chrome site settings for the app address.
- Tags are empty: run `V phone-tags` on the computer and push, then Settings, Refresh tags.

## For developers

- `node tools/serve.js 8080` serves the app locally; `node tests/mock-github.js --port 8787 --repo test/vault --token test-token` starts a mock GitHub. Open `http://127.0.0.1:8080/?api=http://127.0.0.1:8787` (the API override works only on localhost).
- `node tools/make-icons.js` generates the icons into `icons/` (not stored in git; the release build runs it).
- Bump `version.js` on every release: it names the offline cache and the update.
- `node --test` runs the tests.
