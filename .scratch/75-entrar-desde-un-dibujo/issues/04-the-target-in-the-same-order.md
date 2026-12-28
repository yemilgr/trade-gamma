# 04: The target in the same order as the stop

**What to build:** an option's Underlying stop can carry a target: one market sell with two conditions joined by "or". Only if ticket 01 says IB takes it; if not, close this as `wontfix` and have ticket 07 say that no target is sent. Spec: [../spec.md](../spec.md).

**Blocked by:** 01, 03

**Status:** ready-for-agent

- [ ] The stop and the target are told apart by their side and the option's right, never by their order in the list
- [ ] Each price can be changed alone; the other stays
- [ ] The order is never sent with one of its conditions lost
- [ ] Close, Close Half and a changed quantity keep both
- [ ] A Managed Trail on the underlying, and a moved Underlying stop, keep the target
- [ ] BE Stop, BE Trail, and a stop or a trail on the contract's chart drop it, and their previews say so
- [ ] The account's rows and the companion's holdings give the target
- [ ] `GLOSSARY.md` gets the term for a target at a price of the underlying
