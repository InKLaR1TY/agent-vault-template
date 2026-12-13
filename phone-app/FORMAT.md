# Phone inbox item format

Each captured item is one folder, committed in one atomic commit:

```
inbox/phone/<YYYYMMDD-HHMMSS>-<rand4>/
  item.md
  <attachments>
```

- Folder name: local time of the phone, then 4 random lowercase base36 characters. It is also the item `id`.
- Pending means the folder exists. There are no status files.

## item.md

```
---
id: 20261213-091500-k3x9
created: 2026-12-13T09:15:00+03:00
type: note
tags: [school, idea]
new_tags: [bike repair, "a, b"]
device: phone
lang: ru
---

Body text as typed (or a voice draft transcript).
```

- Keys always appear in this order, one per line.
- `created`: ISO 8601 with the local UTC offset.
- `type`: `note | voice | sketch | photo | file | mixed`. When not given: text only is `note`; text plus any attachment is `mixed`; only audio is `voice`; only `sketch.png` / `sketch.svg` is `sketch`; only images is `photo`; anything else is `file`.
- `tags`: English canonical vault tags, lowercase latin kebab-case (`^[a-z0-9]+(-[a-z0-9]+)*$`). Anything else is rejected by the library.
- `new_tags`: free text typed by the user in any language, trimmed, whitespace collapsed, no duplicates. A value containing `, [ ] { } : # " ' \` or leading/trailing spaces is written as a JSON double-quoted string.
- `device`, `lang`: plain scalars (`lang` is `ru` or `en`).
- Body: after the closing `---` and one blank line; empty when there is no text.

## Attachments

Stored next to `item.md` under a sanitized name: path separators and Windows-reserved characters become `_`, control characters are dropped, leading dots are stripped, at most 80 characters with the extension kept, duplicates get `-2`, `-3` before the extension. Conventional names: `voice.webm`, `sketch.png` + `sketch.svg`, `photo-1.jpg`.

Limits: over 20 MB per item gets a warning flag, over 25 MB is refused.
