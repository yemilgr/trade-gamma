# 02: Criteria, `reject_context`, settings and `.env.example`

**What to build:** `Criteria` gains `max_iv_rank` and `max_iv_hv_ratio` (`float | None`); pure `reject_context(ctx, criteria) -> str | None` in `options.py` (rejects if any active measure is over its cap; a measure without data never rejects). `OPT_MAX_IV_RANK` and `OPT_MAX_IV_HV_RATIO` in `config.py` (unset, unparsable or not finite is `None`), as `FIELDS` of `settings.py` (rank 0 to 1, ratio over 0, `null` a valid override that disables). `.env.example` gets both, commented.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Rank over its cap, ratio over its cap, both under, and a missing measure each give the right result
- [ ] Both settings read from the environment and overridable from the page, `null` clearing one
- [ ] Out-of-range overrides raise `SettingError(field)` and keep the previous set
- [ ] Unset: nothing changes in `rank` or `reject_reason`
- [ ] pytest
