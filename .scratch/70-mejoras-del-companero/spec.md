# 70. Mejoras del compañero

Estado: spec cerrado; tickets en [issues/](issues/).

El Compañero guarda cada llamada y deja de repetirse; el código busca los Setups del Playbook y calcula sus precios, y el modelo solo los juzga; cada Recomendación sabe si sigue en pie; un banco de pruebas mide el Playbook sobre las sesiones grabadas; y el diario mide también la gestión. Sale del [borrador](borrador.md), que guarda el porqué de cada decisión y las ideas que siguen en propuesta o aplazadas (A3, C3, C4, D1–D3, L1, L3). Cambia partes del [spec 57](../57-companero-de-trading/spec.md). Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Compañero**, **Recomendación**, **Playbook**, **Resumen de mercado**, **Diario del compañero**, **Setup**, **Detector**, **Banco de pruebas**, **Tenencia**, **Gráfico fuente**, **Alerta**, **Replay**). ADR: [0029](../../docs/adr/0029-the-code-detects-setups-the-companion-judges-them.md); también 0024 y 0025. UI en inglés (ADR 0001).

## Por qué

Lo que dejó el uso real (11 y 14 de diciembre) y las pruebas del 19 y 20:

- **Calla sin rastro**: el 14 hizo 26 llamadas y dejó 1 tarjeta. Las llamadas sin tarjeta no se guardan, y los `Wait` con regla ("N3: sin régimen"), que son juicios, se descartan antes del diario (`Companion.wake`).
- **Repite**: 9 `CLOSE` por S3 en unos 30 minutos sobre las mismas tenencias de QQQ. El Resumen de mercado ya lleva las 5 últimas Recomendaciones del ticker (`previous_recommendations`), pero las instrucciones no dicen qué hacer con ellas, y no lleva lo que hizo el usuario después.
- **Lo despierta cualquier Alerta** (los diez interruptores de `alerts.ts`): cada cruce de nivel es una llamada, la mayoría sin nada que juzgar.
- **El modelo calcula los precios**: busca E1–E4 en 60 velas y calcula la entrada, el stop y el objetivo. Claude lo hace bien (el 20-dic, el stop al centavo), pero un modelo local puso un corto con el stop por debajo de la entrada. Las reglas del Playbook ya se pueden calcular.
- **Casi nada es medible**: 20 Recomendaciones en 2 sesiones, y un `Close`, un `Take partial` o un `Move stop` no tienen resultado. El 20-dic, con el Playbook nuevo, 2 de 3 entradas tocaron el stop en minutos, una de ellas por 0,02 $ antes de llegar al objetivo: 3 casos no bastan para saber si el stop es demasiado ajustado.

## Llamadas

- **Una fila por llamada** en una tabla nueva (`companion_call`): hora, ticker, precio, qué la despertó, modelo, latencia, número de Recomendaciones, `reason` y si la pidió el usuario.
  - Las automáticas, con Recomendación o sin ella.
  - También lo pedido por el usuario (Analyze now, las preguntas y el Pre-market brief), marcado como pedido, para que el recuento de la ventana de 5 h salga entero. Sigue sin contar para el límite diario de llamadas automáticas.
  - Una llamada que los límites no dejan hacer no es una llamada y no deja fila. Una que falla deja fila, con el error.
- **Sustituye al contador** de `companion-calls.json`: las llamadas automáticas del día se cuentan en la tabla. El límite y el contador del panel (`23 / 60 automatic calls`) no cambian.
- **`reason` obligatorio**: la respuesta gana un `reason` de unas 12 palabras, aunque la lista de Recomendaciones vaya vacía (`no rule applies: price between levels`). Los `Wait` con regla se guardan en la fila de la llamada, no como tarjeta: una llamada automática sigue sin crear tarjeta si no hay nada que hacer.
- Cada Recomendación del diario apunta a la llamada que la hizo, y una repetición (abajo) también la anota.
- **En el panel**, bajo el resumen del día: `26 calls · 1 card · 25 silent`, plegado. Al desplegarlo, cada llamada sin tarjeta con su hora, su ticker, qué la despertó y su `reason`.
- El `reason` sigue la regla de las Recomendaciones (ADR 0024): nunca la cantidad, el precio medio ni el P&L de una Tenencia.

## No repetir

### El modelo sabe lo que ya dijo

- `previous_recommendations` gana la Tenencia de cada una y cuántas veces se repitió.
- El Resumen de mercado lleva también las ejecuciones del ticker desde la más antigua de esas Recomendaciones (hora, compra o venta, contrato y precio; sin cantidad).
- Las instrucciones dicen qué hacer con ellas: no repetir un consejo que sigue en pie y no cambiarlo sin una regla que lo justifique.

### El backend junta las repeticiones

- Una Recomendación nueva **repite** a la anterior del mismo ticker si tiene la misma acción, la misma regla y la misma Tenencia (o ninguna, en las entradas), y no ha habido ninguna ejecución del ticker desde la anterior. Que el precio se haya movido no cuenta: si el consejo es el mismo, es el mismo consejo.
- Una repetición no crea otra fila del diario ni otra tarjeta: la existente gana un contador y la hora de la última vez (`CLOSE ×9 since 09:42`), y su `why` pasa a ser el último. El diario la mide desde la primera vez, con sus precios.
- La voz, el popup y la notificación solo saltan con una tarjeta nueva. Una repetición solo actualiza la tarjeta en el panel, donde sube (ver *Tarjetas con estado*).
- Una ejecución del ticker corta la cadena: la siguiente Recomendación, aunque sea igual, es nueva.
- Con dos clientes abiertos, los dos ven la misma tarjeta actualizada.

## Detectores de Setups

### Detectores

- **En la página**, en un módulo puro de TypeScript, como `alerts.ts`: la página ya calcula el VWAP, el rango de apertura, el RVOL, los niveles, los muros y los dibujos, y el Replay y el banco de pruebas usan los mismos módulos (ADR 0029).
- **Qué tiene Detector**:
  - Los Setups E1–E4.
  - N1 (la hora) y N2 (1,5R) como filtros: un Setup que no los pasa no se confirma, y no se llama al modelo.
  - G1, G2 y N3 como contexto: el régimen va con el Setup.
  - S3 y S4 para las Tenencias (ver *Qué despierta al Compañero*).
- **Las medidas son las del Playbook**: M (0,03 × ATR diario), tocar un nivel (llegar a menos de M viniendo de fuera), la vela de confirmación, el rearme, el primer nivel en el camino y 1,5R. Sus números están en el código, iguales a los del Playbook, y el banco de pruebas puede cambiarlos para comparar.
- **La vela de confirmación** es la del Gráfico fuente del ticker si es de 2m o 5m; si es de 1m, se agrupan de 2 en 2. Con otro intervalo no corre ningún Detector, y el panel lo dice.
- **Estados por ticker y Setup**: `inactivo → armado → confirmado → invalidado`. Por ejemplo, `E3: crossed VWAP at 10:05, waiting for the retest`. E3 caduca si no hay retesteo en 6 velas de confirmación. Un Setup sobre un nivel vuelve a contar cuando el precio se ha alejado de él más de 0,1 × ATR.

### Los precios los calcula el Detector

Un Setup confirmado trae:

- **Entrada**: el cierre de la vela de confirmación.
- **Stop**: más allá del extremo de la vela de confirmación o del nivel, el que esté más lejos, más M.
- **Objetivo**: el primer nivel en el camino (en E2 también el máximo o mínimo anterior del movimiento). Si no está al menos a 1,5R, N2 lo bloquea.
- **Invalidación**, como dato (ver *Invalidación como dato*).
- La regla, la dirección, la hora de la confirmación y el régimen.

### El Compañero juzga

- Un Setup confirmado despierta al Compañero con el Resumen de mercado y el Setup con sus precios.
- Responde si lo **acepta**, con una confianza y un `why`, o lo **rechaza**, con un motivo. No cambia los precios.
- Uno aceptado es una Recomendación con los precios del Detector. Uno rechazado no hace tarjeta: queda en la fila de la llamada con su motivo.
- **Entradas sin Detector**: el modelo puede seguir proponiendo una entrada E1–E4 que ningún Detector ha confirmado (en Analyze now, por ejemplo), pero la tarjeta sale marcada `not confirmed by the detector`.
- **Reglas sin Detector**: una regla que el usuario añada al Playbook y no tenga Detector la sigue buscando el modelo en las velas, como hoy.
- **El Playbook** marca qué reglas tienen Detector, y dice que cambiar su texto no cambia el Detector.

### Qué despierta al Compañero

Cambia el *Cuándo piensa* del spec 57.

- **Sí**: un Setup confirmado; la invalidación de una Recomendación que respalda una Tenencia (S3: la tomada, ver *Tarjetas con estado*); la hora de S4 con una Tenencia abierta; y lo de las Tenencias que ya había (una ejecución, el precio cerca de un stop o un take profit, la revisión periódica).
- **No**: los cruces de nivel sueltos, un muro nuevo o que desaparece, el RVOL ≥ 2×. Siguen siendo Alertas, para el usuario.
- Los límites del spec 57 (mínimo entre llamadas, tope diario, ventana de 5 h) no cambian.

### Panel

- Por cada ticker con Detectores, sin llamar al modelo: el régimen (`G1`, `G2` o `N3`) y qué Setups están armados o confirmados, con su hora.
- Si el Gráfico fuente no tiene un intervalo con vela de confirmación, lo dice (`Setups need a 1m, 2m or 5m chart`).
- En el Replay, lo mismo al reloj del Replay, para comprobar los Detectores a ojo contra el gráfico. El Compañero sigue apagado en el Replay (ADR 0025).

## Invalidación como dato

- `invalidation` pasa de texto libre a `{ level, side }` más una etiqueta corta (la de hoy, de 10 palabras como mucho). `level` es un precio o un nivel con nombre (`VWAP`, que se mueve); `side` es `above` o `below`. Se cumple cuando una vela de confirmación cierra al otro lado.
- En las entradas de un Detector la escribe el Detector: en E1, un cierre al otro lado del nivel; en E2 y E3, al otro lado del VWAP; en E4, de vuelta dentro del rango de apertura.
- En las demás Recomendaciones la escribe el modelo con el mismo esquema. Si no hay una condición de precio, la deja vacía.
- La página la evalúa en vivo, sin llamar al modelo.

## Tarjetas con estado

### Estados

Según el tipo de Recomendación.

**Entrada** (`Open Long`, `Open Short`): `active` → `taken` | `invalidated` | `expired` | `superseded`

- **`active`** mientras el precio siga a menos de M de la entrada (el Playbook: "no se persigue") y antes de las 15:30 ET (N1).
- **`taken`**: mientras estaba activa, una ejecución del ticker en su dirección. Para un largo, acciones compradas o una call comprada; para un corto, acciones en corto o una put comprada.
- **`invalidated`**: su invalidación se cumplió con una vela de confirmación.
- **`expired`**: el precio se alejó más de M sin que se tomara, o llegaron las 15:30.
- **`superseded`**: hay una Recomendación más nueva del mismo ticker. Una repetición no cuenta: es la misma tarjeta.
- Cuando deja de estar activa sigue mostrando el resultado del diario (objetivo, stop o ninguno), también si caducó: así se ve lo que se dejó pasar.

**Gestión** (`Close`, `Take partial`, `Move stop`): `active` → `followed` | `superseded` | `no longer applies`

- **`followed`**: una venta que cierra la Tenencia (`Close`) o la reduce (`Take partial`), o un stop de la Tenencia movido a menos de M del propuesto (`Move stop`).
- **`superseded`**: hay una Recomendación más nueva de la misma Tenencia.
- **`no longer applies`**: la Tenencia se cerró de otra forma.

**Sin estado**: `Wait` y las respuestas en palabras (preguntas, Pre-market brief) van directas al historial.

### Se calculan, no se guardan

- Los estados salen en la página del precio, la invalidación, las ejecuciones (las marcas de ejecución que ya llegan), las órdenes de la cuenta y las Recomendaciones posteriores. Tras recargar salen igual.
- El diario sigue guardando el resultado (objetivo, stop o ninguno) como hasta ahora.

### Panel

- Arriba, **Now**: las tarjetas activas, la última vista primero. Una repetición actualiza su hora, así que sube.
- Debajo, **Earlier today (12)**, plegado: el resto, cada una con su estado (`Expired`, `Taken`…) y su resultado.
- El resaltado de la que acaba de llegar (30 s) y el botón de leer en voz alta siguen igual.
- **Los cambios de estado son silenciosos**: solo cambian en el panel. Si una invalidación afecta a una Tenencia, ya despierta al Compañero (S3), y su tarjeta de `Close` sí avisa.

## Banco de pruebas

Lo grabado (20-dic): QQQ y SPY tienen 89 sesiones de velas de 1m (desde el 14-ago), unas 38 con GEX (desde el 22-oct) y unas 25–29 con libro. TSLA tiene 45 sesiones, FSLR 60 y las demás acciones menos.

### Paso 1: los Detectores, sin modelo

- Un script de Node, aparte del Replay de la página, con los mismos módulos puros (Detectores, niveles, RVOL, ATR, muros) y los datos del backend (velas de 1m, fotos del GEX y muestras del libro). Se le dan los tickers y las sesiones; sin ellas, todas las grabadas.
- **Cada Setup confirmado se simula como una operación** gestionada por S1–S4: la mitad a 1R o en el primer nivel en contra, el stop a break-even tras el parcial, el cierre por invalidación (S3) y el cierre por la hora (S4).
- **Resultado de cada operación**: en R, con lo máximo que fue a favor y en contra, qué tocó primero y cómo acabó (objetivo, stop, break-even, S3, S4).
- **Los bloqueados también**: cada Setup que una N no deja pasar (N1 por la hora, N2 por no llegar a 1,5R) se guarda con lo que habría dado.
- **Lo que falta** se dice como falta, igual que en vivo: E1 solo se busca en las sesiones con GEX, y los muros solo cuentan donde hay libro.
- **Variantes**: una ejecución puede cambiar los números del Playbook (el margen del stop, M, 1,5R, las velas de E2 y E3, el rearme) sin tocar el Playbook. Así se comparan, por ejemplo, el stop a M del nivel y uno a 0,1 ATR.
- No gasta nada de la suscripción.

### Paso 2: el modelo juzga una muestra

- De los Setups confirmados de una ejecución del paso 1 se elige al azar, repartida entre sesiones, una muestra con **un tope por ejecución**: 100 llamadas por defecto, unos 10 % de la ventana de 5 h.
- Para cada uno se arma el Resumen de mercado de ese instante con el mismo `buildBriefing` y se pregunta al Compañero con las mismas instrucciones que en vivo. Acepta o rechaza el Setup.
- **Lo que mide**: el R de los aceptados frente al de los rechazados. Si el modelo no mejora al Detector, sobra en las entradas.
- Se para si la ventana de 5 h pasa el tope del Compañero (`companion_max_usage_percent`). No cuenta para el límite diario de llamadas automáticas.
- Una muestra más grande se hace en varias ejecuciones; mejor a comienzo de semana, porque la semanal es el límite más cercano (68 % el 20-dic).

### Resultados

- **Aparte del diario**, en tablas propias:
  - una fila por ejecución: fecha, texto del Playbook, variantes, motor (o ninguno), tickers y sesiones;
  - una por Setup: ticker, sesión, regla, dirección, hora, entrada, stop, objetivo, si lo bloqueó una N, resultado en R y, si se preguntó al modelo, su respuesta.
- El script resume cada ejecución en la terminal: por regla, cuántos Setups, tasa de objetivo y de stop, R medio y R total; y, con modelo, lo mismo para los aceptados y los rechazados.

## La gestión, medida

### Unidad: R

- R es la distancia del precio en el momento de la Recomendación al stop de la Tenencia: lo que quedaba en juego al decidir. Sirve igual para QQQ, SPY y cualquier acción.
- No es la distancia del precio medio al stop: guardar esa distancia junto con el stop dejaría deducir el precio medio, que el diario no guarda (ADR 0024).
- El diario guarda el stop y el take profit que tenía la Tenencia en ese momento. Uno igual al precio medio (un stop en break-even) se guarda vacío, como ya hace con los precios de una Recomendación.
- Sin stop, la medida va en ATR, y se dice.
- En una opción con stop sobre el subyacente (spec 69), todo se mide sobre el precio del subyacente. Con un stop sobre la prima, en ATR del subyacente, porque el diario no tiene las velas de la opción.

### Qué se mide

Siempre frente a seguir igual: lo que habría pasado con el stop y el take profit que tenía la Tenencia, a los 15 y a los 60 minutos, o hasta la hora de S4 si llega antes. Lo que tocara primero o, si no tocó nada, el precio al final.

- **`Close`**: la diferencia entre cerrar en ese momento y seguir igual. Positiva si cerrar ahorró; negativa si costó.
- **`Take partial`**: lo mismo, sobre la mitad.
- **`Move stop`**: el stop viejo frente al nuevo, cada uno llevado por las velas de 1 minuto hasta el objetivo o el take profit, 60 minutos o S4. La diferencia dice si moverlo ahorró o costó.
- Se calcula con las velas de 1 minuto, como el resto del diario, cuando han pasado los 60 minutos o la sesión ha acabado.

### Dónde se ve

- En la tarjeta: `Close: saved 0.6R in 60 min`, `Move stop: cost 0.3R`.
- En el resumen del día, una línea más: `Management: 4 · saved 1.2R`.

## Fuera

- Un mini-lenguaje en el Playbook para que el usuario defina Detectores, y Detectores en el backend (ADR 0029).
- Que el Detector calcule la confianza: la da el modelo.
- Guardar los estados de las tarjetas en el diario, y las estadísticas de lo seguido o ignorado (C4 en el borrador).
- Simular en el banco la gestión que propondría el modelo: en el banco la gestión es la de S1–S4.
- Una vista de los resultados del banco en la app (llega, si hace falta, con C3).
- Un modelo local (L3 en el borrador, aplazado). La fila de cada ejecución del banco ya dice qué motor se usó.

## Por comprobar

- Con el banco de pruebas, antes de dejar que un Detector despierte al Compañero en vivo: que los Setups confirmados se parecen a lo que el usuario vería en el gráfico.
- Que el `reason` no alargue la latencia de forma apreciable (hoy, unos 5 s).
- Con mercado abierto: cuántas llamadas automáticas hay en una sesión frente a las de hoy, y que las repeticiones quedan en una tarjeta.
