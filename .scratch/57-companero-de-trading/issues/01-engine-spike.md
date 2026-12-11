# 01: Spike: what a companion call costs

**What to build:** a throwaway script calling Claude through the Python Agent SDK with the user's subscription login, with an invented briefing, the draft playbook and the response schema. Measure for Haiku and Sonnet: latency, tokens and what a run of calls takes from the Pro limits (`/usage` before and after). Prove that the call loads no tools, MCP servers, CLAUDE.md, skills or hooks, writes no session transcript, and bills the subscription with no `ANTHROPIC_API_KEY`. Check how the packaged desktop app finds `claude` (a macOS app has a minimal `PATH`). Check the current SDK docs first.

Report the numbers and propose changes to the spec's limits or engine before ticket 02 starts.

**Blocked by:** none

**Status:** done

## Comments

Run 2026-12-11, `claude-agent-sdk` 0.2.192 (bundles Claude Code 2.1.345, the installed version), invented SPY briefing (60 5m candles, levels, one holding; ~3.4k input tokens), draft playbook.

| Variant | Calls | Median / max s | Output tokens | Valid JSON |
| --- | --- | --- | --- | --- |
| Haiku, SDK schema | 8 | 11.4 / 13.8 | 2148 | 8 |
| Haiku, plain JSON, thinking disabled | 12 | 9.4 / 11.8 | 1776 | 12 |
| Haiku, quiet market | 4 | 4.7 / 5.0 | 603 | 4 |
| Sonnet low, SDK schema | 4 | 5.3 / 6.3 | 604 | 4 |
| Sonnet low, plain JSON | 8 | 5.0 / 6.3 | 586 | 8 |
| Sonnet default, SDK schema | 4 | 6.7 / 7.3 | 776 | 4 |

- **Limits** (`RateLimitEvent`, `unifiedWindows`, 1 % resolution): 42 calls took the 5-hour window from 19 % to 22 % and left the weekly one at 28 %. The 24 Haiku calls moved it 1 point, the 16 Sonnet ones 2: about 0.1 % a Sonnet call.
- **Isolation**: with `tools=[]`, `mcp_servers={}`, `strict_mcp_config`, `setting_sources=[]`, `--disable-slash-commands`, `ENABLE_CLAUDEAI_MCP_SERVERS=false` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`: no MCP, skills or slash commands; the only tool is `StructuredOutput`, none with plain JSON. Built-in plugins and agent names are still listed, with no tool to use them.
- **No transcript** written with `--no-session-persistence`.
- **Billing**: `apiKeySource: none`. An `ANTHROPIC_API_KEY` in the backend's environment is used instead of the login unless the options' `env` sets it to `""`.
- **Desktop**: with a minimal `PATH`, `claude` is not found by `which`, and `cli_path=~/.local/bin/claude` works with the login. Not tried from a packaged `.app`. The SDK's bundled binary is 318 MB.
- **Answers**: all followed S1 on the holding. One of 12 Haiku answers also proposed a late `Open Short` against the open long. In the quiet market Haiku returned `Wait/N3` 3 times of 4 instead of an empty list.

Changes made to the spec:

1. Sonnet at low effort for every call: faster than Haiku and steadier.
2. Plain JSON validated by the backend: one turn and no tool at all.
3. A `Wait` from an automatic call draws no card.
4. Show the subscription's usage in the panel and stop automatic calls above 80 % of the 5-hour window.
5. Use the installed `claude` (`cli_path`), not the bundled one, and blank `ANTHROPIC_API_KEY`.
