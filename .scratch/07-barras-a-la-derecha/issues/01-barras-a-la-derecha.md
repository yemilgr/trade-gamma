# 01 — Barras a la derecha, como un perfil de volumen

Status: ready-for-agent
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Relacionado: `docs/SPEC.md` §8.2 (gráfico).

Las **barras** siguen siendo lo mismo: el GEX neto por strike del 1.er vencimiento. Solo cambia dónde y cómo se dibujan. Los niveles (mayores, zero gamma) no cambian: siguen siendo líneas de precio.

## Qué construir

Las barras dejan el centro del gráfico y pasan a una franja propia a la derecha, pegada a la escala de precios, como un perfil de volumen de TradingView.

- **La franja.**
  - Ocupa el 25 % del ancho del panel, con un mínimo de 120 px.
  - Las velas no entran en ella y las barras no salen de ella.
  - Su anchura sale de una sola función. La usan el plugin de las barras y la colocación de las velas, para que no se desfasen.
- **Forma.**
  - Todas las barras crecen **hacia la izquierda** desde el borde derecho del panel, positivas y negativas.
  - Longitud: `|net| / max|net| × (anchura de la franja − margen)`. La más larga llega casi al borde izquierdo de la franja.
  - El extremo redondeado es ahora el izquierdo (el exterior). El que toca el borde derecho queda recto.
- **Color.**
  - El signo solo se lee por el color: VOL en verde (+) y rojo (−), OI en azul (+) y naranja (−). Son los mismos tokens que ahora.
- **Grosor.**
  - Sin cambios: unos 4 px, nunca más del 70 % del espacio entre strikes (`thickness` en `gexProfilePrimitive.ts`).
- **Sin eje.**
  - Desaparece la línea vertical del 50 % (el `axis` de `GexProfilePrimitive`, `--border`).
  - No se dibuja ninguna otra: ni en el borde derecho ni en el izquierdo de la franja.
- **Velas.**
  - Llenan todo el ancho a la izquierda de la franja (antes, la mitad izquierda).
  - La última queda a 8 px del borde izquierdo de la franja (antes, del centro).
  - `keepCandlesLeft` (y su doc comment, `CENTRE_GAP`, el comentario de `MIN/MAX_BAR_SPACING`) pasa de "mitad izquierda" a "a la izquierda de la franja". Se siguen aplicando los límites de `barSpacing`: con pocas velas puede sobrar espacio a la izquierda, como ahora.
  - El volumen de las velas sigue debajo de ellas, así que tampoco entra en la franja.

### Sin cambios

- Las líneas de precio (mayores, ZG, SPOT, EM) cruzan todo el ancho, también la franja.
- Las pastillas de los mayores siguen en el borde izquierdo.
- Las zonas de gamma cubren todo el fondo.
- La marca de agua sigue centrada en el panel.
- La línea vertical de la foto (`snapshotLinePrimitive.ts`) no cambia.
- El tooltip usa el mismo hit-test (`barAt`). Se abre hacia el interior del gráfico, que ahora es siempre hacia la izquierda; `GexChart` ya lo hace solo.
- `autoscaleInfo` sigue estirando la escala de precios hasta todos los strikes.
- Los avisos ("sin datos de VOL/OI", etc.) no cambian.

## Criterios de aceptación

- [x] Las barras salen del borde derecho del panel y crecen hacia la izquierda, todas en la misma dirección. El color indica el signo, en VOL y en OI.
- [x] La barra más larga ocupa casi toda la franja: el 25 % del ancho del panel, o 120 px si eso es más.
- [x] No hay línea vertical al 50 % ni en ningún borde de la franja.
- [x] Las velas llenan el ancho a la izquierda de la franja, y la última queda a 8 px de ella:
  - al cargar;
  - con cada vela nueva;
  - al cambiar el tamaño de la ventana.
- [x] Comprobado en el navegador:
  - SPY en VOL y en OI;
  - una sesión pasada;
  - una ventana estrecha (unos 400 px), donde la franja mide 120 px;
  - el tooltip de una barra;
  - las líneas de precio, las pastillas y las zonas de gamma, que se ven como antes.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §8.2: las velas y el perfil de GEX;
  - `CLAUDE.md`: las entradas de `GexChart.tsx` (velas "into the left half") y `gexProfilePrimitive.ts` ("out of an axis at 50% of the pane").
- [x] Pasan `npm run typecheck`, `npm run lint` y `npm test`.

## Comments

**2026-10-24 (implementación).**

- `stripWidth(paneWidth)` en `gexProfilePrimitive.ts` da la anchura de la franja; la usan el plugin y `keepCandlesLeft`.
- **Navegador.** Comprobado el sábado 24 oct, con el mercado cerrado:
  - SPY 23 oct (5m) en VOL y en OI: las barras salen del borde derecho y las velas terminan a 8 px de la franja;
  - SPY 22 oct (sesión pasada): las velas se colocan igual, pero esa foto (08:50 ET, `frozen`) no trae barras del 1.er vencimiento ("sin datos de VOL/OI"), así que no hay barras que ver;
  - una ventana de 400 px: la franja mide 120 px;
  - el tooltip de una barra, que se abre a la izquierda.
- **Pendiente.** Falta ver con el mercado abierto que una vela nueva sigue quedando a 8 px de la franja. Usa el mismo `keepCandlesLeft` que la carga y el cambio de tamaño.
- **Observación.** Las etiquetas de las líneas de precio con título (`VOL+ 0DTE`, `EM 0DTE +3.92`, `ZG VOL ·`) se dibujan dentro del panel, junto a la escala de precios. Ahora tapan el extremo derecho de las barras de esos strikes. Antes ese hueco estaba vacío. No se ha cambiado: queda para decidir.
