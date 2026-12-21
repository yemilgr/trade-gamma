# Playbook

Intradía. Opciones cortas de QQQ y SPY, y acciones. Todas las reglas se miden sobre el precio del subyacente; qué opción comprar (strike, vencimiento) no es del Playbook. Solo se proponen entradas por los setups E1–E4. Mantén los identificadores: el compañero los cita.

Las reglas marcadas [detector] las busca y calcula el código con los números de este texto: cambiar su texto no cambia el Detector. Una regla sin la marca la busca el compañero en las velas.

## Medidas

- **M**, el margen: 0,03 × ATR diario (unos 0,45 $ en QQQ, 0,35 $ en SPY).
- **Tocar un nivel**: llegar a menos de M de él viniendo de fuera, es decir, con la vela de confirmación anterior cerrada a más de M. Si el precio ya estaba pegado al nivel, no hay toque.
- **Rearme**: un setup sobre un nivel que se invalidó o caducó vuelve a contar cuando el precio se ha alejado del nivel más de 0,1 × ATR.
- **Vela de confirmación**: la del gráfico si es de 2m o 5m; si es de 1m, se agrupan de 2 en 2. Con cualquier otro intervalo no hay vela de confirmación: no se recomiendan entradas y se dice por qué.

## Niveles

Lo que cuenta como nivel en todas las reglas: los Niveles mayores (`VOL+` y `VOL−`, los que trae el resumen), la Zero gamma, el VWAP, PDH/PDL, ORH/ORL, PMH/PML, los muros vivos y las líneas horizontales dibujadas.

## Régimen

El régimen es contexto, nunca prohíbe una entrada: se basa en supuestos y puede estar equivocado. Una entrada en contra del régimen baja un escalón de confianza y lo dice.

- **G1.** [detector] Precio por encima de la Zero gamma: los dealers frenan; favorece los rechazos y la vuelta al VWAP.
- **G2.** [detector] Precio por debajo de la Zero gamma: los dealers aceleran; favorece la continuación.

## Entradas

Para todas:

- **Entrada**: el cierre de la vela de confirmación. Si el precio ya está a más de M de ese cierre, se dice y no se persigue (confianza `low`).
- **Stop**: más allá del extremo de la vela de confirmación o del nivel, el que esté más lejos, más M. En opciones, siempre sobre el subyacente, nunca sobre la prima.
- **Objetivo**: el primer nivel en el camino; en E2 también cuenta el máximo o mínimo anterior del movimiento. Si no está al menos a 1,5R, N2 bloquea la entrada: no se busca uno más lejos.

Setups:

- **E1. Rechazo de un Nivel mayor** [detector]: el precio toca un `VOL+` o un `VOL−`, no lo cruza y una vela de confirmación cierra alejándose. Entrada hacia el lado del que venía el precio: corto si tocó el nivel desde abajo, largo si lo tocó desde arriba.
- **E2. Rebote en el VWAP** [detector]: el precio, que venía a un lado del VWAP (las 3 últimas velas de confirmación cerraron a ese lado), lo toca, no lo cruza y una vela de confirmación cierra alejándose. Entrada en la dirección en que venía.
- **E3. VWAP reclaim** [detector]: el precio, que estaba a un lado del VWAP, lo cruza, una vela de confirmación cierra al otro lado y respeta el VWAP en el primer retesteo: lo toca y la vela de confirmación cierra del lado del cruce. Si no hay retesteo en 6 velas de confirmación, el setup caduca. Entrada en la dirección del cruce.
- **E4. Ruptura del rango de apertura** [detector] (el del gráfico; si no muestra ninguno, el de 15 minutos, 9:30–9:45 ET): una vela de confirmación cierra fuera de ORH/ORL con RVOL ≥ 1,5× en esa misma vela. Entrada en la dirección de la ruptura.

## Confianza

- `high`: se cumplen todas las condiciones de la regla, a favor del régimen y con RVOL ≥ 1,5×.
- `medium`: se cumplen las condiciones, pero en contra del régimen o sin volumen.
- `low`: junto a la Zero gamma (N3), con datos que faltan o están viejos, o con la entrada ya alejada.
- **N3.** [detector] Precio a menos de M de la Zero gamma: no hay régimen claro; una entrada ahí es `low` y lo dice.

## Salidas

- **S1.** Tomar la mitad en el primer nivel en contra o al llegar a 1R, lo que llegue antes.
- **S2.** Tras el parcial, stop a break-even. El resto va al objetivo, sin trailing.
- **S3.** Cerrar si una vela de confirmación hace lo que invalidaba la entrada, sin esperar al stop.
- **S4.** Cerrar las opciones antes de las 15:30 ET y las acciones antes de las 15:55 ET: nada queda abierto para el día siguiente.

## No operar

- **N1.** [detector] Sin entradas antes de las 9:35 ET ni después de las 15:30 ET.
- **N2.** [detector] Sin entradas si el objetivo está a menos de 1,5 veces la distancia al stop.
