# 57. Compañero de trading

Estado: implementados los tickets 02 a 08; falta la prueba con mercado abierto (09).

Un agente de IA en un panel lateral que mira el precio, el GEX, el volumen y las tenencias abiertas, y recomienda entradas, parciales, cierres y cambios de stop según el playbook del usuario. Solo aconseja: nunca envía, cambia ni cancela una orden. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Compañero**, **Recomendación**, **Playbook**, **Resumen de mercado**, **Diario del compañero**, **Alerta**, **Gráfico fuente**, **Tenencia**, **Ticker cargado**). ADR: [0024](../../docs/adr/0024-companion-advises-from-claude-code.md); también 0001, 0003, 0013 y 0023. UI en inglés (ADR 0001).

## Alcance

- Intradía: acciones y opciones de corto plazo, 0DTE incluido, en velas de 1 a 5 minutos. No es para scalping: una respuesta tarda segundos y las Alertas siguen siendo el aviso rápido.
- Vigila los tickers que los gráficos muestran en vivo y las tenencias abiertas. El ticker de una opción es su subyacente.
- Una tenencia cuyo ticker no está en ningún gráfico se analiza solo con los datos de la cuenta, y la Recomendación lo dice.
- Solo funciona con la app abierta, en la sesión regular (9:30–16:00 ET) y con datos `live`. La excepción es el **Pre-market brief**, que se pide antes de la apertura.
- **Fuera**: ejecutar órdenes, dibujar un Bracket pendiente desde una Recomendación, herramientas del agente, noticias, calendario económico, las skills de [claude-trading-skills](https://github.com/tradermonty/claude-trading-skills) (están pensadas para swing; solo se toman ideas para el Playbook), editor del Playbook dentro de la app (llega después, en el [spec 63](../63-editor-del-playbook/spec.md)), estadísticas del diario más allá del resumen del día, after-hours.

## Motor

- Claude Code con el login de la suscripción del usuario (Pro), desde el backend, con el Agent SDK de Python. Detrás de una interfaz, para poder pasar a API key sin tocar el resto.
- **Sin herramientas, sin servidores MCP y sin la configuración del usuario** (CLAUDE.md, skills, hooks, conectores). El usuario tiene conectores con herramientas de órdenes: que no se carguen es un requisito de seguridad, con un test.
- `ANTHROPIC_API_KEY` vacía en el `env` de las opciones (si el backend la tiene, se usaría en vez del login y facturaría por tokens) y sin `--bare` (no usa el login de la suscripción).
- El `claude` instalado del usuario (`cli_path`), no el que trae el SDK (318 MB). La app de escritorio no lo encuentra en su `PATH`: se busca también en `~/.local/bin`.
- Sin transcripciones de sesión en disco: llevan datos de la cuenta.
- Cada llamada es independiente: lleva el Playbook, el Resumen de mercado y las últimas Recomendaciones del ticker. El contexto no crece durante el día.
- Responde con un JSON simple (el esquema va en las instrucciones, sin la salida estructurada del SDK, que añade una herramienta y un turno) que el backend valida; una respuesta que no lo cumple se descarta y se anota en el log.
- Sonnet con esfuerzo bajo en todas las llamadas (medido: unos 5 s, más rápido y estable que Haiku).

## Resumen de mercado

Lo que se le manda en cada llamada. La página lo arma (ahí se calculan VWAP, rango de apertura, RVOL y muros, ADR 0023) y el backend le añade las tenencias.

- Ticker, hora ET, precio y las velas recientes del Gráfico fuente (OHLCV).
- Zero gamma, Niveles mayores y Net GEX, si el ticker tiene GEX.
- VWAP, rango de apertura (con los minutos del que muestre el Gráfico fuente; si no muestra ninguno, 15; también para el cruce que lo despierta, y diciendo cuántos son), máximo y mínimo del día anterior, cierre anterior, ATR, movimiento esperado, RVOL.
- Muros vivos, si el ticker tiene liquidez.
- Líneas horizontales y Posiciones dibujadas del ticker.
- Por tenencia: contrato, cantidad con signo, precio medio, precio actual, stop, take profit y P&L. Sin número de cuenta ni saldos.
- Qué lo despertó.
- Lo que falta o está viejo (GEX sin cargar o antiguo, liquidez apagada) se dice como tal; nunca se omite en silencio ni se rellena.

## Cuándo piensa

> Cambiado por el spec 70 ([*Qué despierta al Compañero*](../70-mejoras-del-companero/spec.md)): lo despiertan los Setups confirmados, la hora de S4 y las Tenencias; los cruces de nivel, los muros y el RVOL ya no, siguen como Alertas.

Eventos, detectados en la página con la lógica de `alerts.ts` pero independientes de los interruptores de Alerts:

- Cruce de un nivel, Muro nuevo, RVOL ≥ 2×.
- Una ejecución en la cuenta.
- El precio entra en el último 20 % del camino entre el precio medio de una tenencia y su stop o su take profit.
- Revisión periódica de cada ticker con tenencia abierta.

Y a petición: **Analyze now**, una pregunta escrita o **Pre-market brief** (niveles clave, régimen de gamma y plan).

Límites, aplicados por el backend y ajustables en Settings (grupo **AI Companion**):

| Ajuste | De partida |
| --- | --- |
| Mínimo entre llamadas automáticas de un ticker | 3 min |
| Revisión periódica con tenencia abierta | 10 min |
| Llamadas automáticas al día | 60 |
| Consumo de la ventana de 5 h a partir del cual no hay llamadas automáticas | 80 % |

- Un evento que llega antes del mínimo espera y se junta con los siguientes en una sola llamada.
- Lo pedido por el usuario no cuenta para el tope ni espera, tampoco por encima del 80 %.
- El consumo es el que trae la última respuesta (`RateLimitEvent`); pasada la hora de reinicio de la ventana, deja de contar.
- Con dos clientes abiertos (navegador y app de escritorio) el backend atiende un evento una sola vez.
- Una llamada a la vez; una respuesta sobre un precio de hace más de 60 s se muestra marcada como vieja.
- Si falla la llamada, se llega al límite de la suscripción o no hay `claude`, el panel lo dice. Nada más de la app cambia.

## Panel

- Un panel propio a la derecha, abierto o cerrado (se guarda en el estado guardado).
- Interruptor **Companion** on/off, aparte de abrir el panel. Arranca **apagado** cada vez que se abre la app. Apagado no se hace ninguna llamada.
- Recomendaciones del día, la más reciente arriba, con su hora y su ticker. La que acaba de llegar (o las de la misma respuesta) queda resaltada 30 s. Cada tarjeta tiene un botón que la lee en voz alta (y la detiene). La voz se elige en Settings, **AI Companion**; sin elegir, una local en inglés. Las voces en línea (que mandan el texto a su proveedor) solo si el usuario las elige.
- **Analyze now** y **Pre-market brief**, sobre el ticker del Gráfico activo.
- Una caja de pregunta (se puede escribir en español; responde en inglés). La conversación lleva las preguntas anteriores del ticker y no se guarda.
- Contador de llamadas del día (`23 / 60 automatic calls`) y el consumo de la suscripción, de la ventana de 5 h y de la semanal, tal como lo trae la última respuesta.

## Recomendación

- Acción: `Wait`, `Open Long`, `Open Short`, `Take partial`, `Close`, `Move stop`.
- Precio de entrada, stop y objetivo (los que correspondan), qué la invalida, la regla del Playbook que aplica y confianza (`low`, `medium`, `high`), con una explicación corta (una frase de 20 palabras como mucho; lo que la invalida, 10). La acción se muestra en mayúsculas.
- Nunca propone cantidad: sale del Riesgo y el Presupuesto.
- Una llamada automática sin regla que aplique, o que solo diga `Wait`, no crea tarjeta. Una pedida por el usuario siempre responde, aunque sea `Wait`.
- Las de una tenencia (`Take partial`, `Close`, `Move stop`) suenan y salen como popup (toasts, con las mismas reglas que las Alertas: nunca sacan un rechazo de IB). Las demás se quedan en el panel.

## Playbook

- Un Markdown junto a la base de datos (`playbook.md`, en la carpeta de `DB_PATH`). El usuario lo edita desde el panel (spec 63) o con su editor, y se relee en cada llamada.
- Si no existe, se crea a partir del [borrador](../../backend/src/playbook_default.md).
- Cada regla tiene un identificador (`E1`, `S2`…) que la Recomendación cita.

## Diario del compañero

- En SQLite, una fila por Recomendación: hora, ticker, precio del momento, acción, precios, regla, confianza, explicación, qué la despertó y el modelo. Sin cantidad, precio medio ni P&L (ADR 0024): un precio que sea el precio medio de una tenencia (un stop en break-even) se guarda vacío.
- Después: precio a los 15 y 60 minutos y, si tiene stop y objetivo, cuál se tocó primero (de las velas de 1 minuto; si en la misma vela están los dos, `both`).
- El usuario puede marcar cada tarjeta como útil o inútil.
- El panel muestra el resumen del día: cuántas, objetivo / stop / ninguno, útiles / inútiles.

## Por comprobar

- La app de escritorio empaquetada: el [ticket 01](issues/01-engine-spike.md) solo simuló su entorno.
- Con mercado abierto ([ticket 09](issues/09-live-market-check.md)): que las cifras de la tabla no se comen el límite de Pro ni callan cuando importa.
- La documentación de Anthropic no prohíbe ni autoriza expresamente una app personal con el login propio (revisado 2026-12-11). Si cambia, el motor pasa a API key.
