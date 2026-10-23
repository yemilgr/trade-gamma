# 03 — Líneas del movimiento esperado

Status: ready-for-agent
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

- [ ] Las líneas salen de `profileLevels` (`chart/levels.ts`) o de una función hermana, no de cálculos sueltos en `GexChart`.
- [ ] Comprobado en el navegador:
  - en vivo, en un perfil pasado y con un perfil sin EM;
  - el botón **líneas** las oculta;
  - el cambio VOL/OI no las mueve.
- [ ] Documentación actualizada:
  - `docs/SPEC.md` §8.2 (líneas de precio);
  - la línea de `chart/levels.ts` en `CLAUDE.md`.
- [ ] Pasan `npm run typecheck` y eslint.

## Comments
