# 70. Mejoras del compañero (borrador)

Estado: **lo aceptado está en el [spec](spec.md)** (2026-12-20), con sus tickets en [issues/](issues/). Lo que sigue en propuesta o aplazado (A3, C3, C4, D1–D3, L1, L3) se queda aquí, a la espera de lo que enseñe el banco de pruebas.

| Ideas | En el spec | Tickets |
| --- | --- | --- |
| B3, B1 | *Llamadas*, *No repetir* | 01, 02 |
| C2 | *La gestión, medida* | 03 |
| A1, A4 | *Detectores de Setups*, *Invalidación como dato* (ADR 0029) | 04, 06, 07, 10 |
| C1 | *Banco de pruebas* | 05, 08 |
| B2 | *Tarjetas con estado* | 09 |
| A2 | Hecha: el Playbook instalado es [playbook-propuesto.md](playbook-propuesto.md) | — |

Cada idea lleva un id (`A1`, `L2`…) y un estado: **propuesta**, **aceptada**, **aplazada** o **descartada**. Las decisiones quedan en el registro del final.

## 0. De dónde partimos (2026-12-19)

Lo que dice el uso real (tabla `recommendation` y `companion-calls.json`):

- **20 Recomendaciones en 2 sesiones** (11 y 14 de diciembre). Ninguna desde entonces.
- **El Playbook sigue siendo el borrador**: `data/playbook.md` es idéntico a `playbook_default.md`.
- **Repite**: 9 `CLOSE` por S3 en unos 30 min sobre las mismas tenencias de QQQ (filas 3–13). Cada llamada es independiente y no sabe que ya lo dijo.
- **Calla sin rastro**: el 14 hizo 26 llamadas y dejó 1 tarjeta. Las llamadas sin tarjeta no se guardan, así que no se puede saber si callar fue lo correcto.
- **Casi nada es medible**: 1 sola entrada (E1, confianza `low`). `Close` y `Move stop` no tienen resultado: el diario solo mide qué se tocó primero cuando hay stop y objetivo. 2 tarjetas marcadas útiles, 0 inútiles.
- El ticket 09 (prueba con mercado abierto) sigue pendiente.

**P0, respondida**: dejó de usarse porque el trabajo estaba en otros features, no por ruido, desconfianza, límites ni latencia. El diario no es un veredicto sobre el compañero: son dos sesiones y un Playbook sin corregir. Por eso lo primero es darle un Playbook de verdad y usarlo, no rediseñarlo.

## 1. Que juzgue mejor

### A1. El código detecta, el modelo juzga — aceptada (2026-12-20)

**Hoy**: lo despiertan todas las alertas de `alerts.ts` (`COMPANION_WATCH`, los diez interruptores): cualquier cruce de un nivel, un muro nuevo o que desaparece, o un RVOL ≥ 2×. Después, el modelo busca E1–E4 en 60 velas y calcula él mismo la entrada, el stop y el objetivo. Ahí fallaron los modelos locales (L2), con un stop al otro lado de la entrada.

**Detectores fijos** en un módulo puro de TypeScript en la página, como `alerts.ts`. La página ya calcula el VWAP, el rango de apertura, el RVOL, los niveles, los muros y los dibujos, y el replay (C1) también corre ahí.

- **Qué tiene detector**: los setups E1–E4; N1–N3 como filtros; G1/G2 como contexto; y S3/S4 para las tenencias. Usan las medidas del Playbook: M, la vela de confirmación (la del gráfico de origen si es de 2m o 5m; si es de 1m, agrupadas de 2 en 2), el primer nivel en el camino y 1,5R.
- **Estados por ticker y setup**: `inactivo → armado → confirmado → invalidado`. Por ejemplo, "E3: cruzó el VWAP a las 10:05, falta el retesteo".
- **El detector calcula los precios**: un setup confirmado trae el Bracket entero, con la entrada (cierre de la vela de confirmación), el stop (fórmula del Playbook), el objetivo (primer nivel en el camino) y la invalidación (A4). Si no llega a 1,5R, N2 lo bloquea y no se llama al modelo.
- **El modelo juzga**: recibe el setup confirmado con su Bracket. Lo acepta, con una confianza y un `why`, o lo rechaza con un motivo (que va a la fila de la llamada, B3). No cambia los precios.
- **Entradas sin detector**: el modelo puede proponer una entrada E1–E4 que ningún detector ha confirmado, pero la tarjeta sale marcada como "not confirmed by the detector". Así se ve qué se le escapa al detector sin perder la entrada.
- **Qué lo despierta**: un setup confirmado o una tarjeta invalidada (A4, que es lo que pide S3), además de lo de las tenencias (ejecuciones, el precio cerca de un stop y la revisión periódica). Los cruces de nivel sueltos, los muros y el RVOL dejan de despertarlo. "Armado" se ve en el panel sin llamar al modelo.
- **El panel, sin modelo**: el régimen (G1, G2 o N3) y qué está armado o confirmado de cada ticker con detectores.
- **Reglas sin detector**: una regla que el usuario añada y no tenga detector la sigue buscando el modelo en las velas, como hoy. El Playbook dice qué reglas tienen detector, y que cambiar su texto no cambia el detector.

**Coste**: alto. Es el corazón del spec.

**Lo que el Playbook no decía con números**, ya fijado en él (2026-12-20):

- E2, "venía a un lado del VWAP": las 3 últimas velas de confirmación cerraron a ese lado.
- E3, el retesteo: tocar el VWAP, y que la vela de confirmación cierre del lado del cruce. Si no hay retesteo en 6 velas de confirmación, el setup caduca.
- Tocar un nivel (E1, E2 y E3) exige venir de fuera: la vela de confirmación anterior cerró a más de M. Si el precio ya estaba pegado al nivel, no hay toque, como en SPY 16-dic 14:30.
- Rearme: un setup sobre un nivel que se invalidó o caducó vuelve a contar cuando el precio se ha alejado del nivel más de 0,1 ATR.

### A2. Escribir el Playbook de verdad — hecha (2026-12-19)

**Propuesta**: una sesión de preguntas (skill `grilling`) para reescribir las reglas, partiendo de cómo opera el usuario de verdad. Opcional: extraer de las ejecuciones de IB qué setups opera y dónde pone los stops.

**Coste**: bajo. No es código. Es lo primero, porque todo lo demás se mide contra el Playbook.

**Comprobación (2026-12-20)**: los 12 casos del spike L2, otra vez con Claude Sonnet (esfuerzo bajo) y el Playbook nuevo. Mediana de 5,5 s (2,6–10,4), 12/12 JSON válidos. La ventana de 5 h pasó al 13 % y la semanal al 68 %.

| Caso | Tarjeta | Entrada · stop · objetivo | R | Qué pasó |
| --- | --- | --- | --- | --- |
| SPY 16-dic 10:05 | `Open Long` E1 `medium`, rechazo del `VOL−` 688 | 689,21 · 687,65 · 691,67 (Zero gamma) | 1,6 | **Objetivo** a las 10:09, sin ir nunca en contra |
| SPY 16-dic 14:30 | `Open Long` E1 `medium`, `VOL+` 697 como soporte | 697,42 · 696,65 · 701,88 (PDH) | 5,8 | **Stop** a las 14:39. El objetivo no llega en la sesión |
| SPY 18-dic 10:05 | `Open Long` E2 `low`, rebote en el VWAP, sin GEX | 718,03 · 717,20 · 719,65 | 1,9 | **Stop** a las 10:06 por 0,02 $; el objetivo llega a las 10:19 |

Las otras 9 vuelven vacías, entre ellas QQQ 16-dic 11:45 (junto a la Zero gamma) y las dos tenencias. Sin B3 no se sabe por qué.

Lo que hizo bien:

- Las cuentas del Playbook, exactas: el stop sale de la fórmula al centavo (nivel − M) y la confianza baja cuando toca (en contra del régimen, sin GEX).
- Pasa de 0 entradas a 3: el Playbook nuevo ya no lo deja mudo.

Lo que el Playbook deja abierto (sale del texto, no de un fallo del modelo):

1. **E1, hacia qué lado**: "entrada en contra del nivel" no dice qué hacer si el precio está encima de un `VOL+`. Claude lo tomó como soporte y entró largo (14:30). **Resuelto**: se entra hacia el lado del que venía el precio.
2. **E1, qué objetivo**: el Playbook da varios (VWAP, Zero gamma o el siguiente nivel) sin orden. A las 10:05 el VWAP solo daba 0,8R, y N2 habría bloqueado la entrada. Claude eligió la Zero gamma, que está más lejos y da 1,6R. Si el objetivo puede ser cualquiera de la lista, N2 apenas filtra. **Resuelto**: el objetivo es el primer nivel en el camino, para todos los setups.
3. **Stop muy ajustado**: el stop queda a M del nivel, unos 0,07 ATR (0,77–0,83 $ en SPY). Las dos que perdieron tocaron el stop en 1 y 9 minutos, y la del 18 lo tocó por 0,02 $ antes de llegar al objetivo. Con 3 entradas no basta para cambiar la regla: hay que medirlo con C1.
4. **Un nivel en el que el precio se queda**: a las 14:30 SPY llevaba 25 minutos oscilando sobre el 697 (mínimos 0,2–0,35 por debajo, cierres encima). El Playbook lo cuenta como "toca y no cruza", pero parece más un nivel sin rechazo que un rechazo. **Resuelto** (A1): tocar exige venir de fuera.

### A3. Esfuerzo según lo que se juzga — propuesta

Esfuerzo bajo para la gestión rutinaria; medio, u otro modelo, para entradas y Pre-market brief. Se combina con L3 (motor híbrido).

### A4. Invalidación como dato, no como texto — aceptada (2026-12-20)

`invalidation` pasa de texto libre a `{ level: "VWAP" | precio, side: "above" | "below" }` más una etiqueta corta. Se evalúa con la vela de confirmación. `level` puede ser un nivel con nombre porque el VWAP se mueve.

- En las entradas de un detector la escribe el detector (E1: cierre al otro lado del nivel; E3: cierre al otro lado del VWAP). En las demás tarjetas, la escribe el modelo con el mismo esquema.
- La página marca sola una tarjeta como invalidada o cumplida en vivo, sin llamar al modelo. Si la tarjeta respalda una tenencia, eso despierta al compañero para S3: cerrar sin esperar al stop.
- Es la base de los estados de B2.

## 2. Menos ruido

### B1. No repetir — aceptada (2026-12-20)

**Hoy**: el Resumen de mercado ya lleva las 5 últimas tarjetas del ticker (`previous_recommendations`), pero las instrucciones no dicen qué hacer con ellas y no lleva lo que hizo el usuario después. De ahí los 9 `CLOSE` por S3.

Dos capas:

1. **El modelo sabe lo que ya dijo**. `previous_recommendations` gana la tenencia y las veces repetida, y el Resumen de mercado lleva también las ejecuciones del ticker desde la más antigua de esas tarjetas. Las instrucciones dicen qué hacer con ellas: no repetir un consejo que sigue en pie y no cambiarlo sin una regla que lo justifique.
2. **Red de seguridad en el backend**. Una tarjeta nueva **repite** a la anterior del mismo ticker si tiene la misma acción, la misma regla y la misma tenencia (o ninguna, en las entradas), y no ha habido ninguna ejecución del ticker desde la anterior. Que el precio se haya movido no cuenta: si el consejo es el mismo, es el mismo consejo.
   - No se crea otra fila: se actualiza la existente con el contador y la última hora ("CLOSE ×9 since 09:42"). Las últimas cifras (stop, objetivo, `why`) sustituyen a las anteriores. El diario la mide desde la primera vez.
   - La voz, el popup y la notificación solo saltan con una tarjeta nueva. Una repetición solo actualiza el contador y la hora en el panel.
   - Una ejecución del ticker corta la cadena: la siguiente tarjeta, aunque sea igual, es nueva.

En el panel, la tarjeta repetida sube arriba de **Now**, que ordena las activas por la última vez que se vieron (B2).

### B2. Tarjetas con estado — aceptada (2026-12-20)

**Hoy**: el panel es una sola lista, de la más nueva a la más vieja, con el resumen del día arriba. Una tarjeta no sabe si sigue en pie; solo gana, pasados 15 min, lo que el diario resuelve (qué tocó primero, el stop o el objetivo).

**Estados según el tipo de tarjeta**:

- **Entrada** (`Open Long` / `Open Short`): `activa` → `tomada` | `invalidada` | `caducada` | `superada`.
  - `activa` mientras el precio siga a menos de M de la entrada, lo que ya pide el Playbook ("no se persigue"), y antes de las 15:30 ET (N1).
  - `tomada`: mientras estaba activa, una ejecución del ticker en su dirección (acciones compradas o una call para un largo; acciones en corto o una put para un corto).
  - `invalidada`: su invalidación (A4) se cumplió con la vela de confirmación.
  - `caducada`: el precio se alejó más de M sin que se tomara, o llegaron las 15:30.
  - `superada`: una tarjeta más nueva del mismo ticker (una repetición de B1 no cuenta: es la misma tarjeta).
  - Cuando deja de estar activa sigue mostrando el resultado del diario (objetivo, stop o ninguno), también si caducó: así se ve lo que se perdió.
- **Gestión** (`Close`, `Take partial`, `Move stop`): `activa` → `seguida` | `superada` | `ya no aplica`.
  - `seguida`: una venta que cierra la tenencia (`Close`) o la reduce (`Take partial`), o un stop de la tenencia movido a menos de M del propuesto (`Move stop`).
  - `superada`: una tarjeta más nueva de la misma tenencia.
  - `ya no aplica`: la tenencia se cerró de otra forma.
- **`Wait` y respuestas en palabras**: sin estado, van directas al historial.

**Se calculan, no se guardan**: los estados salen en la página del precio, la invalidación de A4, las ejecuciones, las órdenes y las tarjetas posteriores, así que tras recargar salen igual. Lo que hizo el usuario con cada tarjeta es la semilla de C4.

**El panel**:

- Arriba, **Now**: las tarjetas activas, la última vista primero. Una repetición de B1 actualiza su hora, así que sube.
- Debajo, **Earlier today (12)**, plegado: el resto, cada una con su estado y su resultado.
- Los cambios de estado son silenciosos: solo cambian en el panel. Si una invalidación afecta a una tenencia, ya despierta al compañero (A4, S3), y su tarjeta de `Close` sí avisa.

### B3. Guardar también los silencios — aceptada (2026-12-20)

**Hoy**: `Companion.wake` descarta los `Wait` y las respuestas vacías antes del diario. De las 26 llamadas del 14 queda 1 fila, y los `Wait` con regla ("N3: sin régimen"), que son juicios, se pierden. El único rastro es el contador de `companion-calls.json`.

- **Una fila por cada llamada automática**, con tarjeta o sin ella, en una tabla nueva (`companion_call`): hora, ticker, precio, qué la despertó, modelo, latencia, número de tarjetas y `reason`. Sustituye al contador de `companion-calls.json`. Cada fila de `recommendation` apunta a su llamada, y una repetición de B1 también la anota.
- **`reason` obligatorio**: `Answer` gana un campo `reason` (unas 12 palabras) aunque la lista vaya vacía ("no rule applies: price between levels"). Los `Wait` con regla se guardan en la llamada, no como tarjeta.
- **En el diario, plegadas**: "26 calls · 1 card · 25 silent", que se despliega para ver la hora, el motivo y qué lo despertó de cada llamada sin tarjeta.
- Las llamadas que los límites no dejan hacer (`not_asked`) no son llamadas y no dejan fila.

- **Lo pedido por el usuario también deja fila** (Analyze now, las preguntas y el Pre-market brief), marcado como pedido, para que el recuento de la ventana de 5 h salga entero. No cuenta para el límite diario de llamadas automáticas.

## 3. Aprender del Diario del compañero

### C1. Replay como banco de pruebas — aceptada (2026-12-20)

**Lo que hay grabado** (20-dic): QQQ y SPY tienen 89 sesiones de velas de 1m (desde el 14-ago), unas 38 con GEX (desde el 22-oct) y unas 25–29 con libro (muros). TSLA tiene 45 sesiones, FSLR 60 y las demás acciones menos. El replay de la página (`replay.ts`) corta las velas, el GEX y el libro por el reloj, pero apaga el compañero y no tiene tenencias.

Un banco por lotes, en dos pasos, fuera del replay de la página:

1. **Detectores, sin modelo y gratis**. Un script de Node con los mismos módulos puros (detectores, niveles, RVOL, ATR, muros) y los datos del backend pasa los detectores por cada sesión grabada de los tickers que se le pidan.
   - Cada setup confirmado se simula como una operación gestionada por S1–S4: la mitad a 1R o en el primer nivel en contra, el stop a break-even, el cierre por invalidación (S3) y el cierre por la hora (S4). El resultado de cada operación queda en R, con lo máximo que fue a favor y en contra y qué tocó primero.
   - También se guardan los setups que bloqueó una N (N1 por la hora, N2 por no llegar a 1,5R), con lo que habrían dado. Es lo que pide C3.
   - Lo que falta en una sesión se dice como falta, igual que en vivo. E1 solo se busca en las sesiones con GEX, y los muros solo cuentan donde hay libro.
   - **Variantes**: una ejecución puede cambiar los números del Playbook (el margen del stop, M, 1,5R, las velas de E2 y E3) sin tocar el Playbook. Así se responde si el stop a M del nivel es demasiado ajustado (A2, punto 3).
2. **El modelo juzga una muestra**. De los setups confirmados se elige al azar, repartida entre sesiones, una muestra con **un tope por ejecución** (100 llamadas por defecto, unos 10 % de la ventana de 5 h). Para cada uno se arma el Resumen de mercado de ese instante, con el mismo `buildBriefing`, y el modelo lo acepta o lo rechaza como en vivo. Se compara el R de los aceptados con el de los rechazados: si el modelo no mejora al detector, sobra en las entradas.
   - Se para si la ventana de 5 h pasa el tope del compañero (`companion_max_usage_percent`). No cuenta para el límite diario de llamadas automáticas.
   - Una muestra más grande se hace en varias ejecuciones, mejor a comienzo de semana.

**Resultados aparte del diario**: tablas propias, una fila por ejecución (fecha, texto del Playbook, variantes, motor, tickers y sesiones) y una por operación simulada. El diario sigue siendo solo lo vivido.

**En el replay de la página**: el panel muestra el estado de los detectores al reloj del replay, para comprobarlos a ojo. El modelo sigue apagado en el replay.

### C2. Medir también la gestión — aceptada (2026-12-20)

**Hoy**: el diario solo resuelve qué tocó primero, el stop o el objetivo (`_first_touch`). Un `Close`, un `Take partial` o un `Move stop` no tienen resultado.

Todo **en R**: la distancia del precio del momento de la tarjeta al stop de la tenencia (no desde el precio medio, por el ADR 0024: ver el spec). Sin stop, en ATR.

- **`Close`**: se compara cerrar con seguir dentro. Seguir dentro es lo que habría pasado con el stop y el take profit de la tenencia en los 15 y 60 minutos siguientes, o hasta la hora de S4: lo que tocara primero o, si no tocó nada, el precio al final. Un valor positivo significa que cerrar ahorró; uno negativo, que costó.
- **`Take partial`**: lo mismo, sobre la mitad.
- **`Move stop`**: el stop viejo frente al nuevo, cada uno llevado por las velas hasta el objetivo o el take profit, 60 minutos o S4. La diferencia en R dice si moverlo ahorró o costó.
- El diario lo muestra en la fila de la tarjeta ("Close: saved 0.6R in 60 min").
- En el banco (C1) la gestión es la de las reglas S1–S4, sin modelo: C2 mide la gestión que propuso el compañero en vivo.

### C3. Estadísticas por regla — propuesta

Tasa de objetivo/stop por regla (E1–E4, S1–S4) y cuántas entradas bloqueó cada N que habrían salido bien. Se ve en el panel o en una vista aparte.

### C4. Revisión al cierre o semanal — propuesta

Cruzar las ejecuciones del usuario con las tarjetas: seguida, ignorada u operada sin regla. Con eso el compañero propone cambios concretos al Playbook, que el usuario acepta o no (nunca se aplican solos).

## 4. De asesor a coach (sigue sin poder operar)

### D1. Segunda opinión antes de enviar — propuesta

Armar un Bracket pendiente despierta al compañero con lo que se va a enviar. Responde si cumple el Playbook ("N2: el objetivo está a 1,2R"). No bloquea el envío.

**Pregunta**: la latencia (5–14 s con Claude) puede llegar tarde. ¿Se espera la respuesta o llega cuando llegue?

### D2. Disciplina — propuesta

Avisos sin modelo, por reglas fijas: exceso de operaciones, volver a entrar justo después de una pérdida, acercarse a la pérdida diaria máxima (ya está en la config, `DAILY_LOSS_PERCENT`). Con modelo: una ejecución sin tarjeta que la respalde dispara "¿qué regla era?" y la respuesta va al diario.

### D3. La Recomendación en el gráfico — propuesta

Al pasar el ratón sobre una tarjeta, sus líneas de entrada, stop y objetivo aparecen en el gráfico, solo para mirar, sin orden. El spec 57 dejó fuera "dibujar un Bracket pendiente desde una Recomendación". Una vista previa sin orden quizá no choque con esa decisión; hay que decidirlo en un ADR.

## 5. Modelo local, sin límites de suscripción

### Qué significa "sin restricciones" aquí

- **Sin límites de uso ni coste**: no gasta la ventana de 5 h ni la semanal. Cambia el cálculo que descartó "llamar cada minuto" en el ADR 0024.
- **Privacidad**: las tenencias no salen del Mac (hoy salen en cada llamada, ADR 0024).
- **Sin rechazos ni rodeos** sobre consejo financiero: hay modelos abiertos ajustados para no negarse. En la práctica Claude ya responde a este formato; no parece el problema real.
- **Lo que no cambia**: sigue sin herramientas y solo aconseja. Un modelo local con herramientas podría tocar la cuenta igual que uno remoto. La regla del ADR 0024 sigue en pie.

### La máquina

Apple **M4 Pro con 24 GB** de memoria unificada, 193 GB libres. **Ollama 0.40 ya está instalado**, sin ningún modelo descargado.

Con 24 GB el techo real son modelos de unos 9B a 26B parámetros, cuantizados a 4 bits. macOS no deja a la GPU toda la memoria, y la app, TWS y el navegador también ocupan. Candidatos que citan guías de 2026 (hay que verificarlos antes de elegir): GPT-OSS 20B, Qwen3.5 9B, Gemma 4 26B-A4B. Los de 35B no caben.

**Trampa conocida**: Ollama ajusta el contexto por defecto a la memoria: 4K tokens por debajo de 24 GiB. El Playbook más el Resumen de mercado probablemente lo pasan y se cortarían sin aviso. Hay que fijar el contexto a mano.

### L1. Dónde corre: backend + Ollama, no el navegador — propuesta

| | Backend + Ollama/MLX | Navegador (WebGPU: WebLLM, transformers.js) |
| --- | --- | --- |
| Encaje | Implementa la interfaz `Engine` de `companion.py` (`ask(system, prompt)`): el resto no cambia | Habría que mover el motor, los límites y el diario a la página o duplicarlos |
| Memoria | Lo que deje macOS a la GPU | Unos 4–6 GB para WebGPU: modelos de 3B o menos |
| Rendimiento | llama.cpp/MLX nativo | Más lento y con más memoria que nativo, según estudios de 2026 |
| App de escritorio | Igual que en el navegador | Depende del WebGPU de WebKit dentro de la ventana; sin comprobar |
| GPU | Compite con los gráficos solo por memoria | Compite con Lightweight Charts en la misma pestaña |
| Dos clientes abiertos | Una sola llamada (ya resuelto en el backend) | Cada pestaña cargaría su modelo |

**Recomendación**: backend + Ollama, que ya está instalado. El navegador solo daría modelos demasiado pequeños para este juicio.

### L2. Spike de medición — hecho (2026-12-19)

**Montaje**: 12 Resúmenes de mercado reales de QQQ y SPY (16 y 18 de diciembre, a las 10:05, 11:45, 13:15 y 14:30 ET), armados desde las velas de 1 minuto y los snapshots de GEX de la base de datos. 2 de ellos llevan una tenencia de acciones inventada. Se usan las mismas instrucciones, esquema y Playbook (el borrador) que el compañero. Ollama 0.40.22 con contexto de 16K y el esquema JSON forzado (`format`). Sin TWS abierto (sábado). Scripts en [bench/](bench/).

| Motor | Latencia (mediana · mín–máx) | JSON válido | Memoria | Tarjetas |
| --- | --- | --- | --- | --- |
| Claude Sonnet, esfuerzo bajo | **5,1 s** · 3,9–6,3 | 12/12 | — | 3 `Wait` correctas (N3 ×2, E3) · 0 entradas |
| gpt-oss 20B, razonamiento bajo | 10,2 s · 5,6–22,8 | 12/12 | 12 GB | 1 entrada (perdedora) · 1 `Wait` mal razonada · 1 `Wait` sin regla |
| gpt-oss 20B, razonamiento medio | 25,0 s · 15,7–51,5 | 12/12 | 12 GB | 3 entradas, **las 3 tocan el stop** |
| Qwen 3.5 9B, sin razonamiento | 11,4 s · 7,8–11,8 | 12/12 | 9,4 GB | 2 `Wait`, una mal razonada · casi siempre lista vacía |
| Qwen 3.5 9B, con razonamiento | 22–65 s | 1/4 | 9,4 GB | Agota los tokens pensando y no responde. Se paró a los 4 casos |

**Calidad**: los modelos locales no siguen el Playbook.

- *QQQ 16-dic 11:45*: el precio estaba pegado a la Zero gamma (632,83 frente a 632,88). Claude dijo `Wait` por N3 ("no hay régimen claro"). gpt-oss abrió largo por E3 con un stop a 0,18 y lo tocó en el mismo minuto. Su invalidación ("cierre de 5m por encima de la Zero gamma") no tiene sentido para un largo.
- *QQQ 18-dic 11:45*: gpt-oss medio abrió **corto con el stop por debajo de la entrada** (entrada 675,07, stop 675,00), por un "rechazo" de un VOL+ que el precio había cerrado por encima.
- *A las 10:05* los dos modelos locales citaron N1 ("primeros 5 minutos"), cuando habían pasado 35.
- Ponen reglas que no existen ("None", "N2 / G2").
- Claude no propuso ninguna entrada en los 12 casos y cada `Wait` citaba bien la regla. Con el Playbook borrador eso parece lo correcto, pero 12 casos no bastan para saber si calla de más (B3).

**Velocidad**: el procesado del prompt domina. El prompt tiene unos 3.000 tokens (gpt-oss) o 4.100 (Qwen): gpt-oss los procesa en 4,3 s, Qwen en 6–11 s. Después, el razonamiento añade de 1 a 45 s. Ninguno local baja de Claude.

**Memoria**: con gpt-oss cargado, la memoria libre del sistema bajó al 14 % sin TWS. Con TWS y la app abiertos en sesión, hay riesgo de swap justo cuando más importa.

**Trampas encontradas**:
- Con el esquema forzado y sin tope de tokens (`num_predict`), Qwen se quedó generando más de 10 min en una petición trivial. Un motor local necesita tope de tokens y timeout propios.
- Con razonamiento, Qwen gasta los 3.000 tokens pensando y devuelve vacío.

**Conclusión**: hoy, en este Mac, un modelo local **no sirve como juez de entradas**: más lento, peor y con errores de bulto (un stop al otro lado). Lo único que lo salva es que no tiene coste ni límites. Podría servir para lo mecánico **solo si A1 le da hecho el análisis** (los detectores dicen "E3 confirmado, N3 no aplica"), y aun así habría que medirlo otra vez.

**Dato de paso**: la última respuesta de Claude informaba de un 12 % de la ventana de 5 h y un **66 % de la semanal**. El límite semanal está más cerca que el de 5 h.

### L3. Motor híbrido — aplazada (ver L2)

- **Local**: las llamadas automáticas (frecuentes, rutinarias, ahora sin límite), el replay (C1) y la gestión de tenencias.
- **Claude**: lo pedido por el usuario (Analyze now, preguntas), las entradas confirmadas por A1 y el Pre-market brief.
- Ajuste en Settings, grupo **AI Companion**: qué motor para qué.

A1 y L3 se refuerzan: con los detectores, el modelo ya no tiene que encontrar el setup, solo juzgarlo, y un modelo pequeño puede bastar.

**Preguntas**:
- ¿Los límites de llamadas automáticas (3 min, 60 al día) siguen teniendo sentido con un motor local, o pasan a ser solo antirruido?
- El diario ya guarda el modelo de cada Recomendación: ¿basta para comparar motores?

### Consecuencias para los ADR

Un ADR nuevo que modifique el 0024: un segundo motor local, qué decide cuál se usa, y que las tenencias ya no salen del Mac cuando juzga el local.

Otro por A1: el código detecta y calcula el Bracket, y el modelo solo lo acepta o lo rechaza. Lo que despierta al compañero deja de ser cualquier alerta (spec 57) y pasa a ser un setup confirmado o una tarjeta invalidada.

## 6. Orden propuesto (a discutir)

1. **A2** Playbook real: barato, y todo depende de él. *Hecha.*
2. **B1 + B3** No repetir y guardar silencios: atacan el ruido que se ve en el diario. *Aceptadas.*
3. **A1 + A4** Detectores e invalidación como dato. *Aceptadas.*
4. **C1 + C2** Banco de pruebas y medir la gestión. *Aceptadas.* El paso 1 de C1 no gasta nada; el paso 2 tiene tope. El consumo semanal (68 % el 20-dic) es el límite a vigilar.
5. **B2** Tarjetas con estado. *Aceptada.*
6. Lo demás (C3, C4, D1–D3) según lo que enseñen los pasos anteriores.
7. **L3** Volver a medir un modelo local cuando A1 exista, o con un Mac con más memoria.

## 7. Registro de decisiones

| Fecha | Decisión |
| --- | --- |
| 2026-12-19 | Se abre el borrador. |
| 2026-12-19 | Spike L2: gpt-oss 20B y Qwen 3.5 9B, más lentos que Claude y sin seguir el Playbook. **Aceptada**: el motor local se aplaza hasta que exista A1. |
| 2026-12-19 | P0: se dejó de usar por estar con otros features. Se mantiene el orden de la sección 6, empezando por A2. |
| 2026-12-19 | A2: sesión de preguntas sobre el Playbook. Propuesta en [playbook-propuesto.md](playbook-propuesto.md). El régimen (G1/G2, N3) solo da contexto y baja la confianza, nunca prohíbe. Confirmación con velas de 2m o 5m (la del gráfico; las de 1m se agrupan). Stop más allá de la vela de confirmación o del nivel + 0,03 × ATR. Fuera ±1 ATR. N4 (pérdidas seguidas) queda fuera del compañero. |
| 2026-12-19 | Playbook instalado en `backend/data/playbook.md` (copia del anterior en `playbook.md.2026-12-19.bak`). D2 se mantiene como propuesta. |
| 2026-12-20 | B3 **aceptada**: una fila por cada llamada automática (sustituye a `companion-calls.json`), `reason` obligatorio y llamadas sin tarjeta plegadas en el diario. |
| 2026-12-20 | Comprobación de A2 con los 12 casos: 3 entradas (1 objetivo, 2 stops), cuentas exactas y cuatro huecos del Playbook (E1, hacia qué lado y qué objetivo; stop ajustado; nivel en el que el precio se queda). |
| 2026-12-20 | Playbook: E1 entra hacia el lado del que venía el precio, y el objetivo de toda entrada es el primer nivel en el camino (en E2 cuenta también el máximo o mínimo anterior del movimiento). Si no da 1,5R, N2 bloquea. El stop ajustado espera a C1. |
| 2026-12-20 | B1 **aceptada**: el modelo recibe sus tarjetas de la sesión, y el backend junta una repetición (misma acción, regla y tenencia, sin ejecución entre medias) en la tarjeta existente, sin volver a avisar. |
| 2026-12-20 | A1 y A4 **aceptadas**: detectores en la página que calculan el Bracket entero; el modelo lo acepta o lo rechaza. Una entrada sin detector sale marcada. Despierta un setup confirmado o una tarjeta invalidada, no los cruces de nivel. La invalidación es un dato que la página evalúa en vivo. |
| 2026-12-20 | Playbook, para los detectores: tocar exige venir de fuera (vela anterior a más de M); E2 pide 3 velas a un lado del VWAP; E3 caduca sin retesteo en 6 velas; un setup se rearma al alejarse el precio 0,1 ATR del nivel. |
| 2026-12-20 | C1 **aceptada**: banco por lotes en Node. Primero los detectores por todas las sesiones grabadas, sin modelo, con operaciones simuladas por S1–S4 en R y variantes de los números del Playbook. Después, el modelo juzga una muestra con tope (100 llamadas). Resultados en tablas propias, no en el diario. |
| 2026-12-20 | C2 **aceptada**: `Close`, `Take partial` y `Move stop` se miden en R frente a seguir igual, a 15 y 60 min o hasta S4. |
| 2026-12-20 | B2 **aceptada**: estados por tipo de tarjeta, calculados en la página. Una entrada caduca al alejarse el precio más de M o a las 15:30. Se marcan tomadas o seguidas por las ejecuciones y las órdenes. Panel con **Now** arriba y **Earlier today** plegado. Los cambios de estado son silenciosos. |
| 2026-12-20 | B3: lo pedido por el usuario también deja fila, marcado como pedido. |
| 2026-12-20 | Lo aceptado pasa a un solo [spec](spec.md) con 11 tickets, y al ADR 0029. C2 mide en R desde el precio del momento, no desde el precio medio, porque guardar la distancia al precio medio junto con el stop dejaría deducirlo (ADR 0024). |

## Fuentes (modelo local)

- [Best Local LLM for 24GB and 32GB Macs (Oct 2026)](https://llmcheck.net/blog/best-local-llm-24gb-mac-october-2026/)
- [Best LLM for MacBook Pro M4 Pro with 24GB RAM (2026)](https://modelfit.io/blog/best-llm-macbook-pro-m4-pro-24gb/)
- [Ollama vs LM Studio vs MLX on Mac: M4 24 GB Benchmark](https://computingforgeeks.com/ollama-lm-studio-mlx-mac/)
- [MLX vs Ollama on Apple Silicon (2026)](https://willitrunai.com/blog/mlx-vs-ollama-apple-silicon-benchmarks)
- [Llamas on the Web: llama.cpp WebGPU backend (arXiv 2605.20706)](https://arxiv.org/html/2605.20706)
- [WebLLM: A High-Performance In-Browser LLM (arXiv 2412.15803)](https://arxiv.org/html/2412.15803v1)
- [Local-first AI with WebGPU in Chrome](https://www.sitepoint.com/local-first-ai-webgpu-chrome-guide/)
