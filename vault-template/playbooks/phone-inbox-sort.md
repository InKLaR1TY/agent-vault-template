# Sort the phone inbox
When: the user says "sort the inbox", or the session start shows "Phone inbox: N pending".
Projects: all
Checked: 2026-12-13
Tags: #vault #integrations

## Steps
1. `V inbox` lists pending items; `V inbox show <id>` prints one with its attachments. Attachments sit in `inbox/phone/<id>/`.
2. Route by the item's tags:
   - project slug tag: media go to `projects/<slug>/assets/`; durable facts go to the card or decisions.md; nothing else.
   - kind tags (idea, buy, learn, risk, someday, decision): `V later add --text "<self-contained note>" --tags <area>,<kind>`.
   - personal or profile facts: `me/`. Never write into `my-notes/` unless the item itself says so.
3. `new_tags`: add the tag to `_system/tags.md` with an English name and a `| ru:` name if useful, or map it to an existing tag (a Russian word usually matches an existing `ru` name).
4. Voice: transcribe locally if a tool exists, otherwise tell the user it is not transcribed. Sketch: read the PNG with vision.
5. After the content is saved elsewhere: `V inbox done <id>`, then `V sync now`.

## Traps
- Never invent content for a voice or image item you could not read.
- Unclear item or unclear routing: leave it in the inbox and ask the user.
- Do not copy secrets from an item into the vault; say where the user keeps them.
- An item without tags: decide from the text, do not guess a project.

## Done when
- Every handled item is saved at its destination and its folder is removed; unclear items are listed to the user.
