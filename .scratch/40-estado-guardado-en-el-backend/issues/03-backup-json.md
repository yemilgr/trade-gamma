# 03: Backup to kept-state.json and restore

**What to build:** after each kept-state write (debounced, ~1 s), dump the whole table to `kept-state.json` next to `DB_PATH` (atomic: write a temp file, then rename). At startup, if the table is empty and the file exists and parses, restore it; a corrupt file is ignored with a warning and never overwritten with an empty dump while the table is empty.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] A write produces the file with every key
- [ ] Deleting the DB and restarting restores the keys
- [ ] An empty table never overwrites a non-empty file at startup
- [ ] A corrupt file doesn't stop the backend
- [ ] The file is flushed on a clean shutdown (SIGTERM)
- [ ] pytest
