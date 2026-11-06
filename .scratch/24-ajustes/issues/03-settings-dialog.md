# 03: The Settings dialog

**What to build:** ⌘, / Ctrl+, (`SETTINGS` in `shortcut.ts`, by `event.key === ','`, `preventDefault`) and a top bar button (`Settings · ⌘,`, `aria-keyshortcuts`) open a modal on `DialogBackdrop.tsx` with the sections of spec 24 in a left column. Each field shows its label, control, the environment's value as placeholder (from `GET /api/settings`, `--` without an answer), **Reset** when it has an override, and a grey note of when it takes effect. **Save** stores the overrides and closes (disabled with an invalid field, the error under it); **Cancel**, Escape or a click outside discard. The footer says "Saved in this browser. The backend uses it while this page is connected." The shortcut is in the help dialog; opening it closes the other dialogs and any of them closes it. See spec 24 and ADR 0005; UI text in English.

**Blocked by:** 01 (Effective settings in the backend), 02 (Settings model and kept overrides)

**Status:** ready-for-agent

- [ ] ⌘, opens and closes it; nothing opens it over another dialog; the focus goes back where it was
- [ ] Every field of the table is there, in its section, with its range checked as typed
- [ ] Reset removes one override; Cancel leaves the kept ones untouched
- [ ] Without a backend answer the dialog opens, editable, with `--` as environment values
- [ ] Keyboard-only use works (Tab order, Escape, Enter on Save); `aria-label`s in English
- [ ] vitest for the shortcut; the dialog's model stays in `settings.ts`
