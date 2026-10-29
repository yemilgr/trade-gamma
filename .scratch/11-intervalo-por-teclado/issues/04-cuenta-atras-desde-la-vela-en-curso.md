# 04 — Cuenta atrás desde la vela en curso

Status: resolved
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **sesión**). Spec: [11 — Intervalo por teclado](../spec.md): "Decisiones clave" (la cuenta atrás) y "Frontend" (cuenta atrás). Relacionado: `docs/SPEC.md` §8.2.

## Qué construir

Que la cuenta atrás de la vela (`vela 5m · 03:12`) diga lo que le falta a la vela en curso según su propia hora de inicio, y no según los múltiplos del intervalo desde la medianoche ET. Así acierta también con 20m y con horas, que no empiezan en múltiplos de las 9:30.

- La vela en curso es la última del gráfico, en vivo o cargada. Su fin es su `time` más la duración del intervalo, sin pasar de las 16:00 ET de su sesión.
- Si ese fin ya pasó (la vela siguiente aún no ha llegado), muestra `00:00`.
- Como hoy, solo se ve con el mercado abierto en la vista en vivo.

## Criterios de aceptación

- [x] `time.test.ts`:
  - en 5m, la cuenta atrás desde una vela empezada a las 10:05 ET;
  - en 20m y en 1h, desde una vela empezada a las 9:30 ET, por ejemplo, y no desde un múltiplo;
  - el tope de las 16:00 ET, con una vela de 1h empezada a las 15:30 ET;
  - `00:00` con el fin ya pasado.
- [ ] Comprobado en el navegador con el mercado abierto: en 5m, la cuenta atrás llega a `00:00` cuando abre la vela siguiente y vuelve a empezar. Si el ticket 01 ya está hecho, lo mismo en 20m y en 1h.
- [x] Documentación actualizada: `docs/SPEC.md` §8.2 (la cuenta atrás) y la entrada de `time.ts` en `CLAUDE.md`, si la menciona.

## Comments

Implementado en la rama `spec-11-intervalo-por-teclado` (2026-10-29). Queda por comprobar a mano, con el mercado abierto: la cuenta atrás llega a 00:00 cuando abre la vela siguiente, en 5m, 20m y 1h.
