# 01 · Modelo y guardado

Status: resolved

Spec: [../spec.md](../spec.md)

## Qué construir

La parte pura de la sincronización en `frontend/src/layout.ts`, con vitest en `layout.test.ts`:

- `SyncGroup` (`interval`, `indicators`, `gex`, `liquidity`) y `Sync` (un booleano por grupo), `NO_SYNC` (todos apagados). `Layout` gana `sync: Sync`.
- Qué campos de `ChartConfig` pertenece a cada grupo (`gex` = `metric` + `gex`).
- `syncChange(layout, index, change)`: como `updateChart`, pero de los campos de `change` que pertenecen a un grupo encendido, aplica el valor también a todos los gráficos de `layout.charts` (ocultos incluidos). Los campos de un grupo apagado, y `symbol`, solo al gráfico `index`.
- `setSync(layout, group, on)`: al encender, copia los campos del grupo del gráfico activo a todos; al apagar, solo cambia el booleano.
- `loadLayout` / `saveLayout`: `sync` campo a campo (falta o no booleano: apagado); un layout guardado sin `sync` carga con todos apagados; el de la migración de antes de layouts también.

## Criterios de aceptación

- [ ] `syncChange` con el grupo encendido cambia todos los gráficos, ocultos también; con él apagado, solo el pedido; `symbol` nunca se propaga.
- [ ] Un cambio con campos de dos grupos, uno encendido y otro no, propaga solo el del encendido.
- [ ] `setSync` encendiendo copia del activo; apagando no toca ningún gráfico.
- [ ] El layout guardado se lee y escribe con `sync`; con valores no válidos o ausentes, todo apagado.
- [ ] `npm test`, `typecheck` y `lint` pasan.

Blocked by: nada

## Answer

Done in 9442672: `SyncGroup`, `Sync`, `NO_SYNC`, `syncChange`, `setSync` and `sync` kept in `loadLayout` / `saveLayout` (`frontend/src/layout.ts`, tests in `layout.test.ts`).
