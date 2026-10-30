# 1. The UI is in English

Date: 2026-10-30 · Status: accepted

## Context

The interface started out in Spanish, like `docs/SPEC.md` and `GLOSSARY.md`: menus (**velas**, **liquidez**, **indicadores**), notices ("cargando XYZ…", "sin burbujas: falta Level 1"), tooltips, `aria-label`s, and dates and numbers formatted `es-ES` ("24 oct", "12.400 acciones a 763,53"). The code, its comments, the backend's logs and its API errors were already in English.

## Decision

From 2026-10-30 every text the user sees is in English, and dates and numbers are formatted `en-US`, with times on a 24-hour ET clock (`Oct 24, 15:44:12 ET`, `Fri, Oct 23`, `12,400 shares at 763.53`).

There is one language, so the strings stay as plain literals where they're used, with no i18n layer.

## Consequences

- New UI text is written in English, even when the request, the spec or the glossary is in Spanish.
- `docs/SPEC.md` and `GLOSSARY.md` stay in Spanish. The UI strings they quote are the old Spanish ones; the code and `CLAUDE.md` have the English ones.
- The backend's `/api/profiles` still labels its first entry `"último"`. The frontend picks that entry by its position and never shows the label.
