# 01 — Modo muros

Status: ready-for-agent
Blocked by: —

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**libro**, **muestra**, **mapa de liquidez**, **muro**). Spec: [13 — Muros de liquidez](../spec.md): "Muros", "Estado guardado" y "Frontend". Relacionado: `docs/SPEC.md` §8.1 y §8.2.

## Qué construir

El mapa de liquidez en modo **muros**, de principio a fin y por defecto: solo los precios con tamaño amarillo o blanco que se mantienen, como barras horizontales continuas, sin los puntos sueltos. El modo **puntos** es el mapa de hoy, intacto. La etiqueta del tamaño de los muros vivos llega en el ticket 02.

- **Modelo** (`liquidity.ts`, puro): `walls(samples, { floor, minSeconds })` → `Wall[]` (`price`, `start`, `end`, `intensity`, `size`, `alive`), como dice la spec:
  - tamaño por precio, bids y asks sumados;
  - escala, el percentil 98 de todos los tamaños;
  - caliente desde `floor` × escala;
  - huecos de hasta `MAX_GAP_SECONDS` (20 s);
  - al menos `minSeconds` de la primera a la última muestra caliente;
  - en orden de intensidad.
- **Estado guardado** (`layers.ts`): `mapMode` (`'walls'` al principio), `wallFloor` (`WALL_FLOORS`, 0,6 al principio) y `wallSeconds` (`WALL_SECONDS`, 60 al principio).
- **Desplegable liquidez**: la fila **mapa como** (muros / puntos); en modo muros, **muros desde** y **muros de**; en modo puntos, **mapa desde**. El resumen dice `muros` en modo muros.
- **Mapa** (`heatmapPrimitive.ts`):
  - `setMode` y `setWallOptions`; los muros se calculan al cambiar las muestras o las opciones;
  - en modo muros, un rectángulo de 4 px de alto por muro, de `timeX(start)` a `timeX(end)`, con `heatColor(intensity)`, recortado a la zona de las velas;
  - `GexChart` le pasa el modo y las opciones.

## Criterios de aceptación

- [ ] Test en vitest de `walls`:
  - un muro con su `start`, `end` e `intensity`;
  - uno más corto que `minSeconds` no sale;
  - un hueco de 20 s no lo corta, y uno mayor lo parte;
  - el umbral es `floor` × el percentil 98 de todos los tamaños;
  - las filas con el mismo precio se suman;
  - `alive` y `size`;
  - en orden de intensidad;
  - sin muestras, ninguno.
- [ ] Test en vitest de `loadLayers`: nada guardado da `walls`, 0,6 y 60; uno guardado vuelve tal cual; un valor fuera de las opciones toma el del principio.
- [ ] `npm run typecheck`, `npm run lint` y `npm test` pasan.
- [ ] Comprobado en el navegador:
  - al principio, y con capas guardadas de antes, el mapa sale en muros y el botón dice `muros · burbujas`;
  - en SPY con el mercado abierto se ven barras horizontales y ningún punto suelto, y las barras crecen con las muestras nuevas;
  - un muro no cambia al hacer zoom ni al desplazar el gráfico;
  - cambiar **muros desde** y **muros de** cambia cuántos hay, y **mapa como: puntos** devuelve el mapa de antes con **mapa desde**;
  - ⌥L enciende y apaga el mapa en los dos modos;
  - en una sesión pasada salen los muros grabados;
  - al recargar se conservan el modo y los ajustes, y en una ventana privada empieza en muros sin errores;
  - el dibujo sigue fluido al desplazar el gráfico con una sesión entera de muestras a 1m.
- [ ] Documentación actualizada:
  - `docs/SPEC.md`: §8.1 (**mapa como**, **muros desde**, **muros de**, el resumen) y §8.2 (los muros);
  - `CLAUDE.md`: `liquidity.ts`, `heatmapPrimitive.ts`, `layers.ts` y la lista de `npm test`.
