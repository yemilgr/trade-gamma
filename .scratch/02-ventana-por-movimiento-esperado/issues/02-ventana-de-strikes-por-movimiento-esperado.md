# 02 — Ventana de strikes por movimiento esperado

Status: resolved
Blocked by: 01

Spec: [spec.md](../spec.md), §2 (medidas), §3 (decisiones), §4.2 (ventana) y §4.5 (configuración). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Cada foto pide a IB solo los strikes de la ventana de cada vencimiento, en vez del ±3% fijo de hoy:

- **Ancho.** ±`GEX_EM_MULTIPLE` (2) × el EM de ese vencimiento en la foto anterior del ticker. Se guarda como fracción del spot y se aplica al spot actual.
- **Sin EM anterior.** La primera foto tras arrancar, un vencimiento nuevo, la carga "cierre" o una foto sin IV ATM usan ±`GEX_STRIKE_WINDOW_PCT`.
- **Límites.** La ventana nunca es más ancha que ±`GEX_STRIKE_WINDOW_PCT`, y siempre entran los 2 strikes más cercanos a cada lado del spot.

Efecto esperado en SPY: de unos 180 contratos (3 lotes) a unos 80–110 (1–2 lotes) por foto. Además, la escala de precios se ajusta a los strikes de la ventana y las velas ganan altura.

## Criterios de aceptación

- [x] `GEX_EM_MULTIPLE` en `Config` y en `backend/.env.example`. El comentario de `GEX_STRIKE_WINDOW_PCT` dice que pasa a ser el tope y la ventana sin EM.
- [x] Tests contra el IB falso:
  - la primera foto de un ticker pide ±`GEX_STRIKE_WINDOW_PCT`, y la siguiente pide ±k·EM de la anterior, distinta en cada vencimiento (la del 1.º es más estrecha que la del 2.º);
  - el tope: un EM grande no pasa de ±`GEX_STRIKE_WINDOW_PCT`;
  - el mínimo: con un EM menor que el espacio entre strikes, entran 2 strikes a cada lado;
  - una foto anterior sin IV ATM, o un vencimiento que no estaba en ella (cambio de sesión), vuelve a ±`GEX_STRIKE_WINDOW_PCT`;
  - la ventana por EM no hace que se vuelva a pedir la banda de contratos de la sesión.
- [ ] Comprobado con IB en horario regular. En `## Comments` se anotan, antes y después y para SPY y QQQ, los contratos y lotes por foto y lo que dura el ciclo.
- [x] Documentación actualizada:
  - en `docs/SPEC.md`: la fila "Solo los 2 primeros vencimientos; strikes a ±3% del spot" de §1, §5 (configuración), §7.2 (strikes) y el paso 1 de §7.3;
  - las líneas de `contracts.py` y `chain.py` en `CLAUDE.md`.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (ticket 02): Hecho. `Chain` guarda, por ticker, el `gex.expected_move` de cada vencimiento de su última foto como fracción del spot, y se lo pasa a `Contracts.options(underlying, spot, session, relative_moves)`. La ventana de cada vencimiento es ±`GEX_EM_MULTIPLE` × EM × spot actual, con tope en ±`GEX_STRIKE_WINDOW_PCT`, que también es la ventana sin EM. Además siempre entran los 2 strikes más cercanos a cada lado del spot (`NEAREST_STRIKES`). La banda de la sesión sigue siendo ±2 × `GEX_STRIKE_WINDOW_PCT` y se recalifica igual que antes. Una foto `frozen` no deja EM, así que la carga "cierre" y la foto que la sigue usan ±3%. `GEX_EM_MULTIPLE` está en `Config`, en `backend/.env.example` y en el `Contracts` de `api.py`. Están actualizados `docs/SPEC.md` (§1, §5, §7.2, el paso 1 de §7.3 y §9) y las líneas de `contracts.py` y `chain.py` en `CLAUDE.md`. Tests en `test_chain.py` (los 5 casos del criterio, más el de la foto `frozen`) y en `test_config.py`. Pasan `uv run pytest` (202), `npm run typecheck` y eslint.
  - **Antes, según las grabaciones** (`data/gex.sqlite`, todas del 23 oct con ±3%): SPY, 180 contratos (3 lotes) en la única foto live (id 6, 09:30 ET) y 184 (3 lotes) en las frozen; QQQ, 168 (3 lotes), solo en frozen (id 5). Si a la foto 6 de SPY se le aplica su propio EM con k = 2, salen 108 contratos (2 lotes): 30 del 0DTE (±7,84) y 78 del 3DTE (±19,9). Esto coincide con el §2 de la spec. La única duración de ciclo en `.run/backend.log` es de 74 s, pero es el primer ciclo tras arrancar (08:50 ET, cargas frozen de SPY y QQQ, con la banda calificada), así que no sirve como referencia del ciclo en horario regular.
  - **Pendiente para la próxima sesión regular (lunes 26 oct):** comprobarlo con IB, el criterio que queda sin marcar. Hay que anotar, para SPY y QQQ, los contratos y lotes por foto y la duración del ciclo, en la 1.ª foto tras arrancar (±3%) y en las siguientes (±2 EM). Con el mercado cerrado no lo he podido ver contra IB real. Hay que comprobar también que las fotos que siguen a la 1.ª se graban `live` (`data_mode`): una foto es `frozen` si lo es cualquiera de sus líneas, y una `frozen` no deja EM, así que una sola línea congelada dejaría la ventana en ±3% sin que se note.
  - **A vigilar:** según el ticket 01, el EM del 0DTE en la apertura sale ≈ 0,67 veces el que descuenta el straddle, porque la IV de IB parece contar T hasta medianoche. Por eso la ventana del 0DTE (2 EM) puede quedar algo estrecha en la apertura. No lo he cambiado: la spec fija k = 2 y T hasta las 16:00 ET.
