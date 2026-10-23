# 02 — Ventana de strikes por movimiento esperado

Status: ready-for-agent
Blocked by: 01

Spec: [spec.md](../spec.md), §2 (medidas), §3 (decisiones), §4.2 (ventana) y §4.5 (configuración). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

Cada foto pide a IB solo los strikes de la ventana de cada vencimiento, en vez del ±3% fijo de hoy:

- **Ancho.** ±`GEX_EM_MULTIPLE` (2) × el EM de ese vencimiento en la foto anterior del ticker. Se guarda como fracción del spot y se aplica al spot actual.
- **Sin EM anterior.** La primera foto tras arrancar, un vencimiento nuevo, la carga "cierre" o una foto sin IV ATM usan ±`GEX_STRIKE_WINDOW_PCT`.
- **Límites.** La ventana nunca es más ancha que ±`GEX_STRIKE_WINDOW_PCT`, y siempre entran los 2 strikes más cercanos a cada lado del spot.

Efecto esperado en SPY: de unos 180 contratos (3 lotes) a unos 80–110 (1–2 lotes) por foto. Además, la escala de precios se ajusta a los strikes de la ventana y las velas ganan altura.

## Criterios de aceptación

- [ ] `GEX_EM_MULTIPLE` en `Config` y en `backend/.env.example`. El comentario de `GEX_STRIKE_WINDOW_PCT` dice que pasa a ser el tope y la ventana sin EM.
- [ ] Tests contra el IB falso:
  - la primera foto de un ticker pide ±`GEX_STRIKE_WINDOW_PCT`, y la siguiente pide ±k·EM de la anterior, distinta en cada vencimiento (la del 1.º es más estrecha que la del 2.º);
  - el tope: un EM grande no pasa de ±`GEX_STRIKE_WINDOW_PCT`;
  - el mínimo: con un EM menor que el espacio entre strikes, entran 2 strikes a cada lado;
  - una foto anterior sin IV ATM, o un vencimiento que no estaba en ella (cambio de sesión), vuelve a ±`GEX_STRIKE_WINDOW_PCT`;
  - la ventana por EM no hace que se vuelva a pedir la banda de contratos de la sesión.
- [ ] Comprobado con IB en horario regular. En `## Comments` se anotan, antes y después y para SPY y QQQ, los contratos y lotes por foto y lo que dura el ciclo.
- [ ] Documentación actualizada:
  - en `docs/SPEC.md`: la fila "Solo los 2 primeros vencimientos; strikes a ±3% del spot" de §1, §5 (configuración), §7.2 (strikes) y el paso 1 de §7.3;
  - las líneas de `contracts.py` y `chain.py` en `CLAUDE.md`.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments
