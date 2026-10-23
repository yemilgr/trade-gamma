# 03 — Líneas del movimiento esperado

Status: resolved
Blocked by: 01

Spec: [spec.md](../spec.md), §4.4 (gráfico). Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md).

## Qué construir

El gráfico marca el movimiento esperado del 1.er vencimiento:

- **Líneas.** Dos líneas grises y finas en `spot de la foto ± expected_move`, con las etiquetas `EM 0DTE +3.92` y `EM 0DTE −3.92` en el eje (el DTE real). Su estilo no se puede confundir con el de los niveles mayores, la zero gamma ni el SPOT.
- **Sin píldora ni entrada en la leyenda**, igual que la zero gamma.
- **Botón líneas:** las oculta junto a los demás niveles.
- **Métrica:** se ven igual con VOL y con OI.
- **Perfil pasado:** se dibujan las de esa foto, con su spot.
- **Sin EM:** si `expected_move` es `null`, no se dibujan.

## Criterios de aceptación

- [x] Las líneas salen de `profileLevels` (`chart/levels.ts`) o de una función hermana, no de cálculos sueltos en `GexChart`.
- [x] Comprobado en el navegador:
  - en vivo, en un perfil pasado y con un perfil sin EM;
  - el botón **líneas** las oculta;
  - el cambio VOL/OI no las mueve.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §8.2 (líneas de precio);
  - la línea de `chart/levels.ts` en `CLAUDE.md`.
- [x] Pasan `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (ticket 03): Hecho. `expectedMoveLevels(profile)`, hermana de `profileLevels` en `chart/levels.ts`, da las dos líneas (`kind: 'expected-move'`) en `spot de la foto ± expected_move` del 1.er vencimiento, o ninguna si es `null`. No recibe la métrica, así que no cambia con VOL/OI. Son grises (`--expected-move`) y de puntos espaciados (`LineStyle.SparseDotted`), un estilo que no usa ninguna otra línea: el SPOT es sólido, los mayores del 1.º discontinuos y los del 2.º y la zero gamma punteados. `App` las suma a los niveles, así que el botón **líneas** las oculta con ellos, y `GexChart` solo pone píldora y leyenda a los `major`. `docs/SPEC.md` §8.2 (y la leyenda del §8.1, que solo lleva los mayores) y `CLAUDE.md` actualizados. Pasan `npm run typecheck` y eslint.
  - **Comprobado en el navegador** con una copia de las grabaciones: en vivo, SPY id 6 (spot 760,01) da `EM 0DTE +3.92` en 763,93 y `EM 0DTE −3.92` en 756,09, sobre el spot de la foto y no el del streaming (761,03); en el mismo sitio con VOL y con OI; el botón **líneas** las oculta y deja el SPOT. Perfil pasado: SPY 2026-10-22 (id 4, spot 760,48) da ±23,11.
  - **Sin EM:** ninguna grabación real lo es, así que añadí a la copia una foto de QQQ (id 7) igual que la 5 pero sin IV en el 1.er vencimiento: no dibuja líneas de EM y el resto se ve igual.
  - **Ojo, del 01:** el EM del 0DTE de la foto frozen del 22 oct (±23,11, el 3 % del spot) no es creíble: sale de una IV ATM de ≈112 %, la frozen de un 0DTE que ya había vencido cuando se tomó la foto (el 23 a las 08:50 ET). Se dibuja tal cual; no lo he tocado aquí.
  - **Sin comprobar:** las líneas con los mensajes `profile` de un ciclo en vivo (el mercado está cerrado); salen del mismo `Profile`.
