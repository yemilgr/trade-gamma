# 01: Comprobar los campos de AD y VOL con el mercado abierto

**Qué hacer:** con TWS abierto, sin otra sesión de IB y el mercado abierto (9:30–16:00 ET), pedir en vivo `AD-NYSE`, `AD-NASD`, `VOL-NYSE` y `VOL-NASD` y anotar todos los campos que llegan durante un par de minutos (`bid`, `ask`, `last`, `bidSize`, `askSize`, `volume`…), y compararlos con lo que muestra TWS para los mismos índices. Decide si ADD y VOLD entran en el score: entran solo si IB da avances y retrocesos (y volumen al alza y a la baja) **por separado**. Comprobar también que `TICK-NASD` y `TRIN-NASD` mandan `last` en vivo.

**Bloqueado por:** el mercado abierto y TWS en marcha

**Status:** ready-for-agent

- [ ] Un script de prueba de solo lectura (client id propio, distinto del 11 del backend) en `backend/scripts/probe_internals.py`.
- [ ] Anotado en `## Answer` qué campo trae qué en cada índice, con valores de ejemplo, si son acumulados del día y sus unidades (VOL en acciones o en miles).
- [ ] Decidido: ADD y VOLD entran (y con qué campos) o quedan fuera. Si quedan fuera, la spec y los tickets 03, 04 y 05 se ajustan (sin grabación, score de TICK y TRIN).
- [ ] La nota "no está comprobado" de la spec se actualiza con el resultado.
