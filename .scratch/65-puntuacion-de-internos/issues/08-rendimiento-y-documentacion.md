# 08: Rendimiento y documentación

**Qué hacer:** comprobar a mano con el mercado abierto que el MIS no ralentiza los gráficos (la razón por la que se quitaron los internos el 2026-11-19), comparar el score con el indicador de TradingView durante una sesión y documentar.

**Bloqueado por:** 05, 06, 07

**Status:** ready-for-human

- [ ] Con el MIS apagado, el perfil del navegador durante un minuto de ticks es como sin la feature.
- [ ] Encendido en cuatro gráficos, el frame sigue fluido y `internals` llega como mucho a 1 por segundo.
- [ ] El score se parece al del Pine en TradingView en la misma sesión, salvo por el % sobre el VWAP, que no está, y por el VOLD, que IB calcula de otra forma (ver el `## Answer` del [ticket 01](01-comprobar-ad-y-vol.md)) (anotar la diferencia).
- [x] `docs/ARCHITECTURE.md` (los módulos nuevos), `GLOSSARY.md` y el `npm test` de `CLAUDE.md` al día; la spec pasa a implementada.

Lo que solo se puede ver contra IB y quedó supuesto al construirlo:

- [ ] Los códigos y textos de los avisos: sin suscripción (10168 / 354 / 162), otra sesión de IB abierta (10197, o un 162 con `different IP address`) y un 162 de `no data`.
- [ ] Cada cuánto manda IB un `TRIN-*` que no cambia: de ahí sale si los 30 minutos que tarda en darse por parado (`TRIN_QUIET_SECONDS`, `internals.py`) están bien.
- [ ] El tope del TICK: el de IB se mueve menos de la mitad que el de TradingView (ver [el cambio del 2026-12-16](../spec.md#cambio-del-2026-12-16-el-trin-fuera-del-score)). Comparar varias sesiones antes de bajar los ±1000 / ±1500.
- [ ] ADD y VOLD se graban durante una sesión entera, y al día siguiente se ven como sesión pasada y en el replay.

## Comments

**2026-12-15.** Documentación hecha. Lo medido sin IB, con un backend falso y cuatro gráficos: con solo precios, ni el score ni el panel del MIS hacen nada (cuenta de llamadas de V8), y el tiempo de script encendido (2.04–2.37 s en 10 s) y apagado (unos 2.17 s) no se distinguen; con `internals`, cada gráfico pinta una vez por mensaje y la página no se vuelve a renderizar; apagado en todos, ni petición ni `watch_internals`. Falta repetirlo en la app con el mercado abierto.

**2026-12-16.** Primera comprobación contra IB, con el mercado cerrado. El histórico de TICK y TRIN llega entero en los dos mercados el 15, el 11 y el 10 de diciembre (390 minutos) y el 27 de noviembre, media sesión (210, cierre a las 13:00). El 14 llega el TICK pero no el TRIN: un 162 con `HMDS query returned no data`, que se trata como que no lo hay. La comparación con el Pine del día 15 sacó el TRIN del score: ver la spec.
