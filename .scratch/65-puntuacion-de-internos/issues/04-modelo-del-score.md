# 04: Modelo del score (`internals.ts`)

**Qué construir:** el módulo puro del frontend que pasa de los minutos al score, con sus pruebas en vitest. Componentes en −1…+1: TICK (EMA de 5 minutos por sesión ÷ 1000 en NYSE, 1500 en NASDAQ), ADD (`(adv − dec)/(adv + dec)` ÷ 0.5), VOLD (`(up − down)/(up + down)` ÷ 0.6), TRIN (`−ln(TRIN)/ln 2`); `Both` como media de los dos mercados; el score como suma ponderada renormalizada sobre los que tienen valor; la señal (EMA 9, reiniciada en la apertura); el tono de cada barra; el estado; el punto de cada vela a cualquier intervalo de minutos u horas. Constantes del módulo, no ajustes.

**Bloqueado por:** — (se puede hacer en paralelo con 02)

**Status:** done

- [x] Cada componente en su tope y pasado de él; TRIN 0.5, 1 y 2.
- [x] Un componente `null` reparte su peso; sin ninguno, `null`.
- [x] `Both` con un mercado sin dato usa el otro.
- [x] La EMA del TICK y la señal empiezan de nuevo en cada apertura; el calentamiento de 5 minutos.
- [x] Tonos `up` / `fading-up` / `down` / `fading-down` / `warm` y estados `BULL` / `BEAR` / `NEUTRAL` / `WARM-UP` / `CLOSED` / `NO DATA`.
- [x] Un punto por vela a 1, 5, 15 minutos y 1 hora, el minuto en curso sustituye al último; nada fuera de la sesión.
- [x] Añadir un minuto o cambiar el último no recalcula la sesión entera.
