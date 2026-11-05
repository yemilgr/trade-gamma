# 04 — Clic en una fila

Status: ready-for-agent
Blocked by: 02, 03

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**tenencia**, **orden activa**, **lanzador**). Spec: [21 — Cuenta](../spec.md): "Clic en una fila".

## Qué construir

Un clic en una fila de **Positions** o de **Open orders** carga su subyacente en el gráfico activo, como elegirlo en el lanzador.

- El subyacente de una opción es su símbolo (`SPY 06 Nov 26 650 C` carga `SPY`); el de una acción, el suyo. Pasa por el mismo `load` de `App` que el lanzador, así que también deja la herramienta de dibujo en el cursor y recuerda el ticker una vez cargado.
- Un valor que no se resuelve como ticker (un futuro, por ejemplo) no hace nada y no deja un aviso. El backend manda el símbolo del subyacente con cada fila.
- La fila es un botón accesible (`role`, foco con el teclado, Enter); la fila bajo el puntero se marca.

## Criterios de aceptación

- [ ] vitest: el subyacente de una acción, de una opción y de un valor sin ticker.
- [ ] `pytest`: el símbolo del subyacente de cada tenencia y orden en el mensaje `account`.
- [ ] `uv run pytest`, `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador: clic en una tenencia de opciones y en una orden cargan el subyacente en el gráfico activo (y no en otro); con dos gráficos, en el activo; con Tab y Enter igual.
- [ ] Documentación actualizada: `CLAUDE.md`.
