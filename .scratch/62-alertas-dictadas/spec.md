# 62. Alertas dictadas

Estado: implementado y aceptado por el usuario (2026-12-15).

Que una **Alerta** ([spec 56](../56-alertas-sobre-niveles/spec.md)) se oiga dicha, además del popup, para saber qué pasó sin mirar. UI y voz en inglés (ADR 0001).

- Interruptor **Speak** en el menú **Alerts**, bajo *notify with*, apagado la primera vez. Es independiente de **Sound**: con los dos, suena el tono y luego la voz.
- **Settings > Notifications > Alert voice**: **Automatic** o una voz inglesa, con **Preview**; se aplica al guardar. Es otra que la voz del companion.
- Solo se dictan las alertas de mercado (cruces, muros, RVOL): ni los avisos del companion, ni fills, ni rechazos.
- Se dice sin la hora y con las abreviaturas en palabras: `SPY crossed above zero gamma vol, 598.42`, `SPY new bid wall at 600.00, 12 thousand`, `SPY relative volume 2.4 times, 5 minutes`.
- Se dicen una tras otra; con tres esperando tras la que se está diciendo, las demás no se dictan (el popup sale igual).
- Parar la lectura de una tarjeta del companion descarta también las alertas en espera.
- Se guarda en la clave `alerts` del estado guardado (`speak`, `voice`).

## Comprobado

El usuario lo dio por cerrado (2026-12-15), sin detalle de la prueba:

- En la app de escritorio: que la voz suena, también con la ventana detrás o minimizada.
