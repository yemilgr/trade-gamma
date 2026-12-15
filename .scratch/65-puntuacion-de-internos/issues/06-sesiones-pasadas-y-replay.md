# 06: Sesiones pasadas y replay

**Qué construir:** con una sesión pasada en el gráfico, el MIS muestra los minutos de esa sesión (TICK y TRIN del histórico de IB para esa fecha, ADD y VOLD si se grabaron). En el replay (spec 64), solo los minutos hasta la hora T, sin mensajes en vivo.

**Bloqueado por:** 03, 05

**Status:** done

- [x] `GET /api/internals?session=` con una fecha pasada pide el histórico de esa fecha y lee lo grabado.
- [x] El replay corta los minutos a T y no escucha `internals`.
- [x] Una sesión sin nada grabado se dibuja con TICK y TRIN solos.
