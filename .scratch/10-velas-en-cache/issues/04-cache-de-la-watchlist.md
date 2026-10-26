# 04 — La watchlist mantiene su caché

Status: ready-for-agent
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [10 — Velas en caché](../spec.md): "Planificador" y "Datos de IB" (límites). Relacionado: `docs/SPEC.md` §7.4 (planificador).

## Qué construir

Que SPY y QQQ (`GEX_WATCHLIST`) tengan su caché de velas al día en 1m, 5m y 15m aunque nunca se abran, para verlos sin IB.

- El `Scheduler` recibe la `CandleCache` compartida con la API.
- En cada ciclo, después de las fotos de todos los tickers, pone al día (`CandleCache.update`) cada ticker de la watchlist en cada intervalo cuya cobertura no llega al cierre de su última sesión.
  - En horario regular no hace nada.
  - Con la última sesión completa, no vuelve a pedir nada hasta la siguiente.
- Va de un (ticker, intervalo) en otro. Comparte con la API la petición en curso, así que nunca se pide lo mismo a la vez.
- Un fallo de IB con uno es un WARNING y sigue con el resto. `cycle()` no hace nada sin IB, e `interrupt()` cancela también la puesta al día en curso.

## Criterios de aceptación

- [ ] Pruebas del planificador (con `Clock`, como en `test_scheduler.py`):
  - fuera de horario, sin clientes, un ciclo pone al día SPY y QQQ en los tres intervalos, y el siguiente ciclo no pide nada a IB;
  - en horario regular no se piden velas para la caché;
  - las fotos del ciclo se toman antes que la caché;
  - un fallo de IB con un ticker deja un WARNING y los demás se ponen al día;
  - `interrupt()` cancela la puesta al día en curso.
- [ ] Comprobado con TWS: con el backend en marcha y el dashboard cerrado tras el cierre, QQQ se ve después sin IB en 1m, 5m y 15m.
- [ ] Documentación actualizada: `docs/SPEC.md` §7.4 y `CLAUDE.md` (`scheduler.py`).
- [ ] Pasan `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test`.
