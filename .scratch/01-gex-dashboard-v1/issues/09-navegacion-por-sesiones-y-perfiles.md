# 09 — Navegación por sesiones y perfiles

Status: ready-for-agent
Blocked by: 04, 08

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.6 (lista de perfiles), §7.7 (sesión pasada), §7.8 (`/api/profiles`), §8.1 y §8.3. Vocabulario: SPEC §2.

## Qué construir

En la barra superior eliges la **sesión** (las fechas con grabaciones, más hoy) y el **perfil** ("último" y una foto cada 15 minutos).

- **Perfil pasado:**
  - Muestra las barras, los niveles mayores y la zero gamma de esa foto, con su SPOT.
  - Las velas son las de la sesión completa, con una línea vertical en la hora de la foto.
  - El perfil no se actualiza hasta que vuelves a "último".
- **Sesión pasada:** funciona igual, y sus velas se piden por REST.

## Criterios de aceptación

- [ ] `GET /api/profiles/{symbol}?date=…` devuelve "último" y, por cada marca de :00, :15, :30 y :45, la última foto anterior o igual a esa hora.
- [ ] `GET /api/candles/{symbol}?interval=…&date=…` devuelve las velas de una sesión pasada: sin `keepUpToDate` y con el final al cierre de esa sesión.
- [ ] En un perfil pasado la vista queda congelada, con la línea vertical y el SPOT de la foto.
- [ ] Volver a "último" retoma la vista en vivo.
- [ ] Hay tests de la lista de perfiles cada 15 minutos y de las velas de una sesión pasada contra el IB falso.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
