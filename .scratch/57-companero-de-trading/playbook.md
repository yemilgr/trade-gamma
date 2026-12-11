# Playbook

El playbook actual se basa en cuatro entradas: rechazos en niveles grandes de GEX, rebotes en el VWAP, recuperaciones del VWAP (VWAP reclaim) y rupturas del rango de apertura. No se proponen entradas por ningún otro setup.

BORRADOR: las condiciones de confirmación, los stops, los objetivos y las reglas de régimen, salidas y no operar son una propuesta; corrígelas. Mantén los identificadores: el compañero los cita.

## Régimen

- **G1.** Precio por encima de la Zero gamma: los dealers frenan; favorecer rechazos y vueltas hacia el VWAP.
- **G2.** Precio por debajo de la Zero gamma: los dealers aceleran; favorecer continuación, no ir contra el movimiento.

## Entradas

- **E1. Rechazo de un nivel grande de GEX** (con G1): el precio llega a un Nivel mayor (`VOL+` o `VOL−`), no lo cruza y una vela de 5m cierra alejándose. Stop al otro lado del nivel; objetivo, el VWAP o la Zero gamma.
- **E2. Rebote en el VWAP:** el precio, que venía a un lado del VWAP, vuelve a tocarlo, no lo cruza y una vela de 5m cierra alejándose. Entrada en la dirección en la que venía; stop al otro lado del VWAP; objetivo, el máximo o mínimo anterior del movimiento o el siguiente nivel.
- **E3. VWAP reclaim:** el precio, que estaba a un lado del VWAP, lo cruza, una vela de 5m cierra al otro lado y lo respeta en el primer retesteo. Entrada en la dirección del cruce; stop al otro lado del VWAP; objetivo, el siguiente nivel.
- **E4. Ruptura del rango de apertura** (el que muestre el gráfico; si no muestra ninguno, el de 15 minutos, 9:30–9:45 ET): una vela de 5m cierra fuera de ORH/ORL con RVOL ≥ 1,5×. Entrada en la dirección de la ruptura; stop dentro del rango; objetivo, el siguiente nivel.

## Salidas

- **S1.** Tomar parcial en el primer nivel en contra (Nivel mayor, muro, PDH/PDL, ±1 ATR) o al llegar a 1R.
- **S2.** Tras el parcial, stop a break-even.
- **S3.** Cerrar si el precio hace lo que invalidaba la entrada, sin esperar al stop.
- **S4.** Opciones 0DTE: cerrar antes de las 15:30 ET.

## No operar

- **N1.** Sin entradas en los primeros 5 minutos ni después de las 15:30 ET.
- **N2.** Sin entradas si el objetivo está a menos de 1,5 veces la distancia al stop.
- **N3.** Sin entradas con el precio pegado a la Zero gamma, sin régimen claro.
