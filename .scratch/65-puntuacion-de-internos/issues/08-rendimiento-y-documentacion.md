# 08: Rendimiento y documentación

**Qué hacer:** comprobar a mano con el mercado abierto que el MIS no ralentiza los gráficos (la razón por la que se quitaron los internos el 2026-11-19), comparar el score con el indicador de TradingView durante una sesión y documentar.

**Bloqueado por:** 05, 06, 07

**Status:** ready-for-human

- [ ] Con el MIS apagado, el perfil del navegador durante un minuto de ticks es como sin la feature.
- [ ] Encendido en cuatro gráficos, el frame sigue fluido y `internals` llega como mucho a 1 por segundo.
- [ ] El score se parece al del Pine en TradingView en la misma sesión, salvo por el TRIN en lugar del % sobre el VWAP y por el VOLD, que IB calcula de otra forma (ver el `## Answer` del [ticket 01](01-comprobar-ad-y-vol.md)) (anotar la diferencia).
- [ ] `docs/ARCHITECTURE.md` (los módulos nuevos), `GLOSSARY.md` y el `npm test` de `CLAUDE.md` al día; la spec pasa a implementada.
