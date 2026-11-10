# 04: Settings fields and preview in the frontend

**What to build:** the two settings in the options section of the settings page, in English, following the other `opt_*` fields (empty means disabled). The Buy Call / Buy Put preview shows IV Rank and IV / HV when there are, the rejection when the filter would refuse, and `IV rank unavailable` when a measure is missing.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Both fields saved, cleared and validated like the other options settings
- [ ] Preview shows the measures, the rejection and the unavailable notice
- [ ] vitest for the model; `npm run typecheck` and `npm run lint` pass
