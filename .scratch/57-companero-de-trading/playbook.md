# Playbook

BORRADOR: reglas genéricas, no son todavía las tuyas. Corrígelas, borra las que no uses y añade tus setups. Mantén los identificadores: el compañero los cita.

## Régimen

- **G1.** Precio por encima de la Zero gamma: los dealers frenan; favorecer rechazos y vueltas hacia el VWAP.
- **G2.** Precio por debajo de la Zero gamma: los dealers aceleran; favorecer continuación, no ir contra el movimiento.

## Entradas

- **E1. Rechazo de un Nivel mayor** (con G1): el precio llega a `VOL+` o `VOL−`, no lo cruza y una vela de 5m cierra alejándose. Stop al otro lado del nivel; objetivo, el VWAP o la Zero gamma.
- **E2. Ruptura del rango de apertura:** vela de 5m cerrada fuera de ORH/ORL con RVOL ≥ 1,5×. Stop dentro del rango; objetivo, el siguiente nivel.
- **E3. Recuperación del VWAP:** el precio vuelve al otro lado del VWAP y lo respeta en el primer retesteo, a favor del régimen. Stop al otro lado del VWAP.

## Salidas

- **S1.** Tomar parcial en el primer nivel en contra (Nivel mayor, muro, PDH/PDL, ±1 ATR) o al llegar a 1R.
- **S2.** Tras el parcial, stop a break-even.
- **S3.** Cerrar si el precio hace lo que invalidaba la entrada, sin esperar al stop.
- **S4.** Opciones 0DTE: cerrar antes de las 15:30 ET.

## No operar

- **N1.** Sin entradas en los primeros 5 minutos ni después de las 15:30 ET.
- **N2.** Sin entradas si el objetivo está a menos de 1,5 veces la distancia al stop.
- **N3.** Sin entradas con el precio pegado a la Zero gamma, sin régimen claro.
