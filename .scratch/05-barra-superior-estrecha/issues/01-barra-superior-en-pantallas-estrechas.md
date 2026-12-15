# 01 — Barra superior en pantallas estrechas

Status: wontfix
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Relacionado: `docs/SPEC.md` §8.1 (layout de la barra superior).

## Problema

La barra superior es una sola fila que no se adapta. Si la ventana es más estrecha que su contenido, la barra se sale por la derecha y toda la página gana scroll horizontal. Con eso, el indicador de estado y la hora del perfil quedan fuera de la vista.

Medido el 2026-10-24 en el navegador (Chromium, el tema de `index.css`):

- **Ancho natural de la barra:** unos 916 px, sin avisos. Por debajo de ese ancho la barra ya se sale. Un aviso o un error ("cierre · descartados: 15 · sin datos de VOL", "ZZZZQ: ticker desconocido…") la alarga más.
- **Ancho de cada control:**

  | Control | Ancho |
  | --- | --- |
  | ticker | 96 px |
  | sesión | 172 px |
  | perfil | 78 px |
  | velas | 65 px |
  | barras | 65 px |
  | líneas | 63 px |
  | hora del perfil y estado | 250 px |

- **A 390 px de ancho** (un móvil), el documento mide 892 px.
- **No afecta al lanzador** (feature 04), que es `position: fixed` y cabe: a 390 px mide 343 px.

Se vio al comprobar el ticket 01 de la feature 04. Ya pasaba antes; no lo causó el lanzador.

## A decidir

- ¿Qué ancho mínimo hay que soportar? ¿Una ventana a media pantalla (unos 640–960 px) o también un móvil (360–420 px)?
- Cómo se adapta. Algunas opciones:
  - que la barra pase a varias filas (`flex-wrap`), con la hora y el estado en la última;
  - esconder los controles menos usados (perfil, velas, barras, líneas) tras un botón;
  - que la barra tenga scroll propio, sin que lo tenga la página.
- Dónde van los avisos y los errores cuando no caben: hoy se recortan con puntos suspensivos y el texto completo sale al pasar el ratón.

## Criterios de aceptación

- [ ] Al ancho mínimo acordado, la página no tiene scroll horizontal y todos los controles de la barra se pueden usar.
- [ ] El indicador de estado y la hora del perfil se ven siempre.
- [ ] A 1280 px la barra se ve como hoy.
- [ ] Comprobado en el navegador a 1280 px, al ancho mínimo acordado y en uno intermedio, con un aviso largo y con un error.
- [ ] `docs/SPEC.md` §8.1 actualizado.
- [ ] Pasan `npm run typecheck` y `npm run lint`.

## Comments

- 2026-12-15: **Cerrado por el usuario, sin hacer.** No se llegó a decidir el ancho mínimo. Las medidas de arriba son de octubre; la barra ha cambiado desde entonces, así que habría que repetirlas si se retoma.
