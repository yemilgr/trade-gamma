# 45 · Bracket en una tenencia abierta

Poner el stop loss y el take profit de una tenencia ya abierta desde el panel de posiciones, con un modal de sliders. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Bracket**, **Tenencia**, **Orden de protección**). ADR: [0015](../../docs/adr/0015-bracket-on-an-open-holding.md); también 0006, 0007, 0009, 0010 y 0013. UI en inglés (ADR 0001).

## Alcance

- Un botón **Bracket** en la fila de cada tenencia y la entrada **Create Bracket** del menú de clic derecho de la fila (Close, Close Half, BE Stop, BE Trail, Create Bracket; las no disponibles, deshabilitadas con el motivo).
- Siempre la tenencia entera. Largas y cortas de acciones, y opciones largas.
- **Fuera**: cantidad parcial, cancelar patas desde el modal, trail.

## Modal

- Una sección por pata (**Stop loss**, **Take profit**) con interruptor (al menos una activa), slider, precio y % respecto al precio medio (con el signo del precio), y el resultado en dólares.
- El slider va de un tick del lado de su pata del mercado hasta 25 % / 95 % de pérdida (acciones / opciones) y 100 % / 300 % de ganancia. Teclear permite pasarse; el modal avisa del lado equivocado como el backend.
- Empieza en los precios que la tenencia ya tiene; si no, en los últimos % usados (`bracket` en el estado guardado), por separado para acciones y opciones (5/10 % y 30/50 % la primera vez).
- PAPER envía al confirmar; LIVE pide un segundo clic. Si falla el take profit tras aceptarse el stop, el stop se queda y el error lo dice.

## Backend

`GET` / `POST /api/bracket/{con_id}`. Valida los dos precios contra el mercado antes de enviar y reutiliza `protect` (stop primero, los dos en un mismo grupo OCA).
