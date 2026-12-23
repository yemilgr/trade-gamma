# 05: Trail an option on its underlying

**What to build:** on the underlying's chart, the trail follows the underlying's price by moving the Underlying stop. Spec: [../spec.md](../spec.md).

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Calls trail under the price, puts over it, to the cent
- [ ] The order is never sent without its condition
- [ ] With several holdings on the ticker the list of spec 73 asks which one
- [ ] It replaces what protects the holding, take profit included, and says so before the click; Underlying stops alone are all moved, each with its quantity
- [ ] Outside regular hours it doesn't move, and goes on at the open
- [ ] The line names the contract, as the Underlying stop's does
