# 03: A conditional buy of an option

**What to build:** the backend previews and places a Buy Call / Buy Put that waits for the underlying to touch a price, with its Underlying stop. Spec: [../spec.md](../spec.md), "Órdenes" and "Contrato y cantidad en opciones".

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] A `MKT` `DAY` buy with a price condition on the underlying, `≤` or `≥` by the side of the price; its stop a GTC child
- [ ] `protective.send` refuses it without its condition; every copy keeps it
- [ ] Premium and delta at the entry are pure functions, tested for a call and a put, both ways, with their bounds
- [ ] The ranking, the filters and the strikes offered use the values at the entry; the remembered pick depends on the entry too
- [ ] The Risk and the Budget size it with those values; the preview gives both the present and the estimated ones
- [ ] The stop is judged against the drawn entry, not the present price
- [ ] The account's rows say what a waiting entry waits for
