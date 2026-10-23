# 09 — Navegación por sesiones y perfiles

Status: resolved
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

- [x] `GET /api/profiles/{symbol}?date=…` devuelve "último" y, por cada marca de :00, :15, :30 y :45, la última foto anterior o igual a esa hora.
- [x] `GET /api/candles/{symbol}?interval=…&date=…` devuelve las velas de una sesión pasada: sin `keepUpToDate` y con el final al cierre de esa sesión.
- [x] En un perfil pasado la vista queda congelada, con la línea vertical y el SPOT de la foto.
- [x] Volver a "último" retoma la vista en vivo.
- [x] Hay tests de la lista de perfiles cada 15 minutos y de las velas de una sesión pasada contra el IB falso.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho. `GET /api/profiles/{symbol}?date=` (hoy por defecto) devuelve "último" y, desde la marca de la primera foto hasta la de la última, la última foto anterior o igual a cada :00/:15/:30/:45 ET; las marcas sin foto todavía se omiten. `GET /api/candles/{symbol}?date=` pide a IB `1 D` acabando en `YYYYMMDD 16:00:00 US/Eastern`, sin `keepUpToDate`.
  - En la barra, **sesión** (hoy y las fechas grabadas) y **perfil** ("último" y las marcas). Una sesión pasada o un perfil pasado congelan la vista: no llegan velas ni perfiles en vivo, el SPOT es el de la foto y una línea vertical marca la vela de la foto. "Último" de una sesión pasada es su última foto grabada.
  - Si dos marcas caen en la misma foto (un hueco), las dos salen en la lista.
  - Tests escritos primero, en `Store.profiles`, `/api/profiles` y las velas por fecha. El frontend no tiene tests: typecheck y eslint.
  - **Sin comprobar en el navegador:** las velas de una sesión pasada necesitan TWS, que no estaba disponible.
