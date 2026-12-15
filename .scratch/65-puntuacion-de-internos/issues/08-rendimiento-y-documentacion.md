# 08: Rendimiento y documentación

**Qué hacer:** comprobar a mano con el mercado abierto que el MIS no ralentiza los gráficos (la razón por la que se quitaron los internos el 2026-11-19), comparar el score con el indicador de TradingView durante una sesión y documentar.

**Bloqueado por:** 05, 06, 07

**Status:** ready-for-human

- [ ] Con el MIS apagado, el perfil del navegador durante un minuto de ticks es como sin la feature.
- [ ] Encendido en cuatro gráficos, el frame sigue fluido y `internals` llega como mucho a 1 por segundo.
- [ ] El score se parece al del Pine en TradingView en la misma sesión, salvo por el TRIN en lugar del % sobre el VWAP y por el VOLD, que IB calcula de otra forma (ver el `## Answer` del [ticket 01](01-comprobar-ad-y-vol.md)) (anotar la diferencia).
- [x] `docs/ARCHITECTURE.md` (los módulos nuevos), `GLOSSARY.md` y el `npm test` de `CLAUDE.md` al día; la spec pasa a implementada.

Lo que solo se puede ver contra IB y quedó supuesto al construirlo:

- [ ] Los códigos y textos de los avisos: sin suscripción (10168 / 354 / 162), otra sesión de IB abierta (10197, o un 162 con `different IP address`) y un 162 de `no data`.
- [ ] Cada cuánto manda IB un `TRIN-*` que no cambia: de ahí sale si los 30 minutos que tarda en darse por parado (`TRIN_QUIET_SECONDS`, `internals.py`) están bien.
- [ ] ADD y VOLD se graban durante una sesión entera, y al día siguiente se ven como sesión pasada y en el replay.

## Comments

**2026-12-15.** Documentación hecha. Lo medido sin IB, con un backend falso y cuatro gráficos: con solo precios, ni el score ni el panel del MIS hacen nada (cuenta de llamadas de V8), y el tiempo de script encendido (2.04–2.37 s en 10 s) y apagado (unos 2.17 s) no se distinguen; con `internals`, cada gráfico pinta una vez por mensaje y la página no se vuelve a renderizar; apagado en todos, ni petición ni `watch_internals`. Falta repetirlo en la app con el mercado abierto.
