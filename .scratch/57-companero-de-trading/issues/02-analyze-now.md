# 02: Analyze now draws a recommendation card

**What to build:** the whole path for one ticker on demand. The panel with its on/off switch, **Analyze now** on the active chart's ticker, the market briefing built in the page (pure, vitest) from the Gráfico fuente, the engine behind an interface in the backend (faked in tests), the playbook file created from the draft and reread on each call, the response's validation, the card, and the errors shown in the panel. The engine configured as ticket 01 proved (its comments), with a test that it has no tools, MCP servers or user settings and a blank `ANTHROPIC_API_KEY`.

**Blocked by:** 01

**Status:** done

## Comments

- Done 2026-12-11. The default playbook moved to `backend/src/playbook_default.md`; the user's is `playbook.md` next to `DB_PATH` (`backend/data/` in development).
- `claude-agent-sdk` is a backend dependency; the installed `claude` is run, not its bundled one.
- Real calls with an invented briefing answered in 6-7 s. Not tried: with live market data, and the packaged desktop app.
- For ticket 03: the page puts `Holdings: not included` in the briefing's `missing`; remove it when the backend adds them.
- For ticket 04: `Companion.analyze` turns an empty answer into a `Wait`, right only for what the user asks; `woken_by` is fixed in `buildBriefing`.
