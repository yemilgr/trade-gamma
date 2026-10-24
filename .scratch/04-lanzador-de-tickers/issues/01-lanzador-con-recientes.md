# 01 — Lanzador con recientes

Status: resolved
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

- [x] vitest es una dependencia de desarrollo y `npm test` prueba el modelo del lanzador. Casos:
  - `remember`: al frente, sin duplicados, tope de 8, y conserva nombre y mercado si la entrada nueva no los trae;
  - `rows`: con la consulta vacía; filtrando por símbolo y por nombre; "cargar «XYZ»" solo cuando ninguna fila tiene exactamente ese símbolo;
  - `initialSelection`: el símbolo exacto, y si no hay, la primera fila;
  - `move`: salta las cabeceras y no da la vuelta.
- [x] Ya no queda campo de texto del ticker en la barra superior.
- [x] Comprobado en el navegador:
  - ⌘K o Ctrl+K con el foco en un selector;
  - Esc y el clic en el fondo;
  - recargar la página conserva los recientes;
  - un ticker inexistente da el error de siempre y no entra en recientes;
  - escribir `QQQ` y pulsar Enter carga QQQ;
  - "cargar «XYZ»" carga un ticker nuevo;
  - desde una sesión pasada, cargar un ticker vuelve a la vista en vivo;
  - con ancho de móvil, el lanzador cabe sin scroll horizontal.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §8.1: la barra superior, y un apartado nuevo del lanzador;
  - `CLAUDE.md`: el lanzador, el modelo y `npm test` en "Setup & Running".
- [x] Pasan `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

- 2026-10-24 (ticket 01): Hecho.
  - **Código:**
    - `launcher.ts` es el modelo puro: `remember`, `rows`, `initialSelection`, `move` y `typedTicker`, con 16 pruebas en `launcher.test.ts` (vitest 5, `npm test`).
    - `recents.ts` guarda los recientes en `localStorage` (clave `trade-gamma.recents`). Lo que no se puede leer o no se entiende es una lista vacía.
    - `shortcut.ts` define el atajo.
    - `components/TickerLauncher.tsx` es el diálogo y `components/TickerIcon.tsx` el monograma.
    - En `App`, un ticker entra en recientes cuando sus velas cargan, con el nombre y el mercado de la fila elegida.
    - El botón del ticker sustituye al campo de texto de `TopBar`.
  - **Desviación:** `rows(query, recents)` todavía no recibe el estado de la búsqueda, porque un parámetro sin usar no pasa eslint. Lo añade el ticket 02, que también tiene que actualizar esa firma en `CLAUDE.md`.
  - **Revisión de código:**
    - El clic en el fondo cierra en `mousedown` con `preventDefault`, para que el foco no acabe en `body`.
    - Un `mousedown` en cualquier parte del diálogo deja el foco en el campo.
    - Tab no sale del campo.
    - El campo y la lista tienen `aria-label`.
    - Los colores de la selección y del fondo son tokens de `:root`.
  - **Después de la revisión:**
    - Los índices del frontend están en una sola tabla, `INDICES` de `launcher.ts`, con el nombre, el mercado, el monograma y el color. El backend sigue teniendo la suya.
    - La selección se deriva de lo escrito y de los recientes. Cuando cambia cualquiera de los dos (por ejemplo, unas velas que terminan de cargar con el lanzador abierto), vuelve a ser la inicial.
    - El árbol de ficheros del §4 de `docs/SPEC.md` lista los ficheros nuevos.
  - **Sin cambiar:** la barra superior se sale de la pantalla a anchos de móvil. Ya pasaba antes y queda fuera de este ticket.
  - **Comprobado en el navegador**, con el backend y TWS en marcha:
    - ⌘K con el foco en el selector de velas, y ⌘K otra vez para cerrar;
    - Esc y el clic en el fondo, y en los dos casos el foco vuelve al selector;
    - `qqq` + Enter carga QQQ desde "cargar «QQQ»";
    - `zzzzq` da "ticker desconocido" y no entra en recientes;
    - desde la sesión del 22 oct, cargar un ticker vuelve a la última sesión;
    - recargar la página conserva los recientes, y unos recientes corruptos empiezan como lista vacía;
    - SPX con `500` e `índice`, y AAPL con su nombre y `NASDAQ` (metidos a mano en `localStorage`; sin búsqueda todavía no hay nombres);
    - a 390 px de ancho el lanzador cabe (343 px). La barra superior ya se salía antes a ese ancho.
  - **Pasan** `npm run typecheck`, `npm run lint`, `npm test` (16) y `uv run pytest` (205).
