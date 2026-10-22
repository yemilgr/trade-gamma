# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Local dashboard that plots the gamma exposure (GEX) map of any optionable ticker (ETFs, stocks, indices) over its candlestick chart, from Interactive Brokers data via [ib_async](https://ib-async.readthedocs.io/). Backend: FastAPI. Frontend: React + Vite + TypeScript with Lightweight Charts. The design is in `docs/SPEC.md` (Spanish), modelled on `docs/reference.png`.

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root (until `GLOSSARY.md` exists, the glossary is `docs/SPEC.md` §2). See `docs/agents/domain.md`.
