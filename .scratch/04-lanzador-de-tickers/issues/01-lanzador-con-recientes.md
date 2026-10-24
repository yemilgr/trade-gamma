# 01 — Lanzador con recientes

Status: ready-for-agent
Blocked by: —

Spec: [spec.md](../spec.md), "Solución", historias 1–24 y 34–50, y "Decisiones de implementación" (Frontend: modelo del lanzador, recientes guardados, icono, lanzador, atajo y barra superior). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**lanzador**, **ticker reciente**).

## Qué construir

El **lanzador** sustituye al campo de texto del ticker. Todavía no busca en IB: solo sirve para volver a los **tickers recientes** y para cargar un ticker escrito.

- **Abrir y cerrar.** ⌘K en Mac y Ctrl+K en el resto lo abren y lo cierran, también con el foco en otro control y sin que se abra la búsqueda del navegador. Esc o un clic en el fondo lo cierran sin cambiar nada. Al abrir, el campo está vacío y tiene el foco. Al cerrar, el foco vuelve a donde estaba.
- **Barra superior.** En lugar del campo de texto hay un botón con el ticker pedido y la pista `⌘K` (`Ctrl K` fuera de Mac). Un clic en él abre el lanzador.
- **Recientes.** Un ticker es reciente cuando sus velas cargan bien; SPY entra así al arrancar. Va al frente, sin duplicados, y hay como mucho 8. Se guardan en el navegador. Si no se pueden leer ni escribir (ventana privada), la lista empieza vacía y nada más falla. Un ticker que da error no entra.
- **Filas.**
  - Con el campo vacío: la sección RECIENTES con todos.
  - Escribiendo: los recientes cuyo símbolo empieza por lo escrito o cuyo nombre lo contiene, sin distinguir mayúsculas. Al final, "cargar «XYZ»" (lo escrito en mayúsculas) si no es el símbolo de ninguna fila.
  - Cada fila lleva icono, símbolo, nombre (si se conoce) y etiqueta: `índice` en SPX, NDX y RUT; el mercado principal si se conoce, y si no, ninguna.
- **Icono.** Es un monograma.
  - Los índices tienen uno fijo: `500` (SPX), `100` (NDX) y `2000` (RUT). También tienen nombre fijo (S&P 500, Nasdaq 100, Russell 2000) desde el principio.
  - El resto lleva sus letras sobre un color fijo, derivado del símbolo, legible en el tema oscuro.
  - El logo llega en el ticket 03.
- **Selección.** Con cada cambio del texto se selecciona la fila cuyo símbolo es exactamente lo escrito, y si no hay ninguna, la primera.
  - ↑/↓ mueven la selección, saltan las cabeceras y no dan la vuelta.
  - La fila seleccionada tiene fondo y barra a la izquierda, y entra en la vista al moverse.
  - El hover selecciona y el clic carga.
- **Cargar.** Enter (o el clic) carga la fila seleccionada con el `onSymbol` de hoy y cierra el lanzador: vuelve a la vista en vivo y pide el perfil otra vez, también con el mismo ticker. Un ticker que no carga muestra el error en la barra superior, como hoy.
- **Aspecto.**
  - Diálogo centrado arriba, sobre un fondo atenuado, de ancho `min(560px, 100vw − 32px)`, con scroll propio en la lista.
  - Campo "Buscar ticker…" con la pista `Esc`.
  - Pie con `↑↓ navegar · Enter cargar · Esc cerrar`.
  - Accesible como diálogo con combobox y listbox (`aria-activedescendant`).
- **Modelo puro.** La lógica vive en un módulo sin React ni DOM: `remember`, `rows`, `initialSelection` y `move`, como en la spec. `rows` ya recibe el estado de la búsqueda, que aquí siempre es `idle`.

## Criterios de aceptación

- [ ] vitest es una dependencia de desarrollo y `npm test` prueba el modelo del lanzador. Casos:
  - `remember`: al frente, sin duplicados, tope de 8, y conserva nombre y mercado si la entrada nueva no los trae;
  - `rows`: con la consulta vacía; filtrando por símbolo y por nombre; "cargar «XYZ»" solo cuando ninguna fila tiene exactamente ese símbolo;
  - `initialSelection`: el símbolo exacto, y si no hay, la primera fila;
  - `move`: salta las cabeceras y no da la vuelta.
- [ ] Ya no queda campo de texto del ticker en la barra superior.
- [ ] Comprobado en el navegador:
  - ⌘K o Ctrl+K con el foco en un selector;
  - Esc y el clic en el fondo;
  - recargar la página conserva los recientes;
  - un ticker inexistente da el error de siempre y no entra en recientes;
  - escribir `QQQ` y pulsar Enter carga QQQ;
  - "cargar «XYZ»" carga un ticker nuevo;
  - desde una sesión pasada, cargar un ticker vuelve a la vista en vivo;
  - con ancho de móvil, el lanzador cabe sin scroll horizontal.
- [ ] Documentación actualizada:
  - `docs/SPEC.md` §8.1: la barra superior, y un apartado nuevo del lanzador;
  - `CLAUDE.md`: el lanzador, el modelo y `npm test` en "Setup & Running".
- [ ] Pasan `npm run typecheck`, `npm run lint` y `npm test`.
