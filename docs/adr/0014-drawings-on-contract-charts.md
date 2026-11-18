# 14. Drawings on contract charts

Date: 2026-11-18 · Status: accepted

## Context

Spec 31 turned the drawing tools off on a contract chart, because drawings were kept per ticker (ADR 0002) and an option's prices would have mixed with its underlying's.

## Decision

Every drawing tool works on a contract chart. Its drawings are kept under their own key, `opt:<conId>` (`drawingKeyOf`, `contractChart.ts`), through the same `/api/drawings/{key}` routes and the same `drawing` table: the key is an opaque text, so there is no schema change. A chart reports its `drawingKey` (the ticker shown, or the contract's) and `App` loads, prunes and saves drawings by key.

## Consequences

- Reopening the same contract brings its drawings back; the underlying's are never shown on it, nor the contract's on the underlying.
- A contract's drawings stay in the database after it expires; they can be removed with "Remove all drawings" while it is shown.
