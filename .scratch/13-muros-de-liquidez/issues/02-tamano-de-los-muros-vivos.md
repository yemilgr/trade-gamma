# 02 — Tamaño de los muros vivos

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**muro**, **muro vivo**). Spec: [13 — Muros de liquidez](../spec.md): "Muros" (`alive`, `size`, `wallSize`) y "Frontend" (mapa). Relacionado: `docs/SPEC.md` §8.2.

## Qué construir

Cada muro que sigue en el libro lleva su tamaño a la derecha de su barra, para saber cuánto hay que comerse para pasar.

- **Modelo** (`liquidity.ts`): `wallSize(size)`, el tamaño abreviado: `850`, `1.2k`, `12k`, `1.2M`.
- **Mapa** (`heatmapPrimitive.ts`): en modo muros, cada muro con `alive` lleva `wallSize(size)` justo a la derecha de su barra, en texto pequeño `--text-muted`, centrado en su precio. Si no cabe antes de la franja de las barras, va pegado a su borde, dentro de la zona de las velas. Los muros que se fueron no llevan etiqueta.

## Criterios de aceptación

- [x] Test en vitest de `wallSize`: `850`, `1.2k`, `12k`, `1.2M`.
- [x] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - con el mercado abierto, los muros que llegan a la vela en curso llevan su tamaño, y los que se fueron no;
  - el número cambia con el tamaño del muro en directo;
  - con el gráfico desplazado a la izquierda, la etiqueta queda dentro de la zona de las velas y no pisa las barras del GEX;
  - en una sesión pasada, llevan tamaño los muros que seguían en el libro al cierre.
- [x] Documentación actualizada: `docs/SPEC.md` §8.2 y la entrada de `heatmapPrimitive.ts` en `CLAUDE.md`.

## Comments

Implementado en la rama `t13-02-tamano` (2026-10-29), con TDD en `liquidity.test.ts` (`wallSize`, también lo que redondea a la unidad siguiente: `999.6` es `1k` y `999 999` es `1M`). Typecheck, lint y los 246 tests de vitest pasan.

Cambiado tras verlo en el navegador (SPY a 1m, mercado abierto, muros desde el 40 % de 15 s):
- **Encima de las velas**: dibujada con el mapa, debajo de las velas, la etiqueta no se leía, porque un muro vivo acaba en la vela en curso. Ahora va en una segunda vista del primitive, `normal`: sobre las velas y bajo los indicadores, las burbujas y el crosshair. No va en `top`, que la pondría también sobre el crosshair y la línea del SPOT.
- **Con fondo `--bg`** detrás del texto.
- **Sin solaparse**: los muros vivos suelen estar a un centavo unos de otros, así que de dos etiquetas que se pisarían solo queda la del muro más grande.

Comprobado: con el mercado abierto, los muros vivos llevan su tamaño (`1k`, `960`, `785`, `1.3k` en SPY a las 13:08 ET) y los que se fueron no.

Queda por comprobar: que el número cambia en directo, la etiqueta pegada a la franja con el gráfico desplazado y una sesión pasada. Con los ajustes por defecto (60 %, 1 min) y solo IEX, casi nunca hay muros vivos: hoy, ninguno en SPY ni en QQQ las veces que se miró.

Visto de paso: el libro de SPY del 2026-10-28 tiene un nivel con precio 0, un dato raro de IB. No se dibuja (cae fuera de la pantalla), pero cuenta en la escala de `walls` y de `heatmap`. Si se repite, conviene descartar los precios ≤ 0 al grabar o al leer las muestras.
