# 70. Mejoras del compañero (borrador)

Estado: **borrador para iterar**. Cuando esté cerrado se parte en specs (`spec.md`) y tickets. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md). Parte del [spec 57](../57-companero-de-trading/spec.md) y del [ADR 0024](../../docs/adr/0024-companion-advises-from-claude-code.md).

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

### A1. El código detecta, el modelo juzga — propuesta

**Problema**: hoy el modelo busca E1–E4 en 60 velas sin procesar. Es caro, ruidoso y propenso a errores de lectura.

**Propuesta**: detectores fijos por regla del Playbook en la página (que ya calcula VWAP, rango de apertura, RVOL, niveles y muros). Cada detector tiene un estado por ticker: `inactivo → armado → confirmado → invalidado`. Ejemplo: "E3: cruzó el VWAP a las 10:05, falta el retesteo".

- El Resumen de mercado lleva el estado de cada setup además de las velas.
- Lo que despierta al compañero es que un setup se arme o se confirme, no cualquier cruce de nivel.
- El panel puede mostrar el estado de los setups sin llamar al modelo (régimen G1/G2, qué está armado).

**Coste**: alto. Los detectores dependen de las reglas: si el usuario cambia el Playbook, los detectores no se enteran.

**Preguntas**:
- ¿Detectores solo para E1–E4 y N1–N3 (lo fijo) o un mini-lenguaje en el Playbook?
- Si el usuario añade una regla que no tiene detector, ¿el modelo la busca solo en las velas como hoy?

### A2. Escribir el Playbook de verdad — hecha (2026-12-19)

**Propuesta**: una sesión de preguntas (skill `grilling`) para reescribir las reglas, partiendo de cómo opera el usuario de verdad. Opcional: extraer de las ejecuciones de IB qué setups opera y dónde pone los stops.

**Coste**: bajo. No es código. Es lo primero, porque todo lo demás se mide contra el Playbook.

### A3. Esfuerzo según lo que se juzga — propuesta

Esfuerzo bajo para la gestión rutinaria; medio, u otro modelo, para entradas y Pre-market brief. Se combina con L3 (motor híbrido).

### A4. Invalidación como dato, no como texto — propuesta

`invalidation` pasa de texto libre a `{ price, side: "above" | "below", close: "1m" | "5m" }` más una etiqueta corta. La página marca sola una tarjeta como invalidada o cumplida en vivo, sin llamar al modelo. Base de B2.

## 2. Menos ruido

### B1. No repetir — propuesta

Si la última tarjeta de esa tenencia o ticker tiene la misma acción y regla y nada importante cambió (setup, nivel cruzado, ejecución), no se crea otra: se actualiza la existente ("CLOSE ×9 desde 09:42"). La llamada lleva al modelo lo que ya dijo y si el usuario hizo algo después.

**Pregunta**: ¿qué cuenta como "nada importante cambió"? ¿Un umbral de precio (½ ATR), un cambio de estado de A1, una ejecución?

### B2. Tarjetas con estado — propuesta

`activa → cumplida (objetivo) | invalidada | caducada (N min) | superada (otra la reemplaza)`. El panel muestra arriba lo vigente; el historial queda debajo o plegado. Depende de A4.

### B3. Guardar también los silencios — propuesta

Una fila ligera por cada llamada sin tarjeta: hora, ticker, qué lo despertó y un motivo corto ("ninguna regla aplica: precio entre niveles"). Permite auditar si calla cuando no debe. Exige pedir al modelo un `reason` aunque la lista vaya vacía.

## 3. Aprender del Diario del compañero

### C1. Replay como banco de pruebas — propuesta

Correr el compañero sobre sesiones pasadas con el replay (`src/replay.ts`). Da cientos de Recomendaciones evaluables en una noche en vez de semanas de mercado.

- Con Claude: unas 0,1 % de la ventana de 5 h por llamada, así que unas 100 llamadas son alrededor del 10 %. Con un modelo local (L1) no hay límite.
- Las del replay van al diario marcadas como `replay`, aparte de las reales.

**Preguntas**: ¿el replay ya tiene los datos que necesita el Resumen de mercado (GEX histórico, muros)? Lo que falte se dice como falta, igual que en vivo.

### C2. Medir también la gestión — propuesta

- `Close`: cuánto se movió el precio a 15 y 60 min en la dirección de la tenencia. ¿Cerrar ahorró o costó?
- `Take partial`: lo mismo, sobre la mitad.
- `Move stop`: ¿el stop nuevo se habría tocado antes que el objetivo?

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

## 6. Orden propuesto (a discutir)

1. **A2** Playbook real: barato, y todo depende de él.
2. **B1 + B3** No repetir y guardar silencios: atacan el ruido que se ve en el diario.
3. **A1 + A4** Detectores e invalidación como dato.
4. **C1 + C2** Replay y medir la gestión, con Claude. El consumo semanal (66 % el 19-dic) es el límite a vigilar: un replay grande, mejor a comienzo de semana.
5. Lo demás (B2, C3, C4, D1–D3) según lo que enseñen los pasos anteriores.
6. **L3** Volver a medir un modelo local cuando A1 exista, o con un Mac con más memoria.

## 7. Registro de decisiones

| Fecha | Decisión |
| --- | --- |
| 2026-12-19 | Se abre el borrador. |
| 2026-12-19 | Spike L2: gpt-oss 20B y Qwen 3.5 9B, más lentos que Claude y sin seguir el Playbook. **Aceptada**: el motor local se aplaza hasta que exista A1. |
| 2026-12-19 | P0: se dejó de usar por estar con otros features. Se mantiene el orden de la sección 6, empezando por A2. |
| 2026-12-19 | A2: sesión de preguntas sobre el Playbook. Propuesta en [playbook-propuesto.md](playbook-propuesto.md). El régimen (G1/G2, N3) solo da contexto y baja la confianza, nunca prohíbe. Confirmación con velas de 2m o 5m (la del gráfico; las de 1m se agrupan). Stop más allá de la vela de confirmación o del nivel + 0,03 × ATR. Fuera ±1 ATR. N4 (pérdidas seguidas) queda fuera del compañero. |
| 2026-12-19 | Playbook instalado en `backend/data/playbook.md` (copia del anterior en `playbook.md.2026-12-19.bak`). D2 se mantiene como propuesta. |

## Fuentes (modelo local)

- [Best Local LLM for 24GB and 32GB Macs (Oct 2026)](https://llmcheck.net/blog/best-local-llm-24gb-mac-october-2026/)
- [Best LLM for MacBook Pro M4 Pro with 24GB RAM (2026)](https://modelfit.io/blog/best-llm-macbook-pro-m4-pro-24gb/)
- [Ollama vs LM Studio vs MLX on Mac: M4 24 GB Benchmark](https://computingforgeeks.com/ollama-lm-studio-mlx-mac/)
- [MLX vs Ollama on Apple Silicon (2026)](https://willitrunai.com/blog/mlx-vs-ollama-apple-silicon-benchmarks)
- [Llamas on the Web: llama.cpp WebGPU backend (arXiv 2605.20706)](https://arxiv.org/html/2605.20706)
- [WebLLM: A High-Performance In-Browser LLM (arXiv 2412.15803)](https://arxiv.org/html/2412.15803v1)
- [Local-first AI with WebGPU in Chrome](https://www.sitepoint.com/local-first-ai-webgpu-chrome-guide/)
