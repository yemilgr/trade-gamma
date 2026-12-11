# 01: Spike: what a companion call costs

**What to build:** a throwaway script calling Claude through the Python Agent SDK with the user's subscription login, with an invented briefing, the draft playbook and the response schema. Measure for Haiku and Sonnet: latency, tokens and what a run of calls takes from the Pro limits (`/usage` before and after). Prove that the call loads no tools, MCP servers, CLAUDE.md, skills or hooks, writes no session transcript, and bills the subscription with no `ANTHROPIC_API_KEY`. Check how the packaged desktop app finds `claude` (a macOS app has a minimal `PATH`). Check the current SDK docs first.

Report the numbers and propose changes to the spec's limits or engine before ticket 02 starts.

**Blocked by:** none

**Status:** ready-for-agent
