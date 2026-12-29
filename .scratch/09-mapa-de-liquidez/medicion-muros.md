# ¿El precio respeta los muros?

Medición con `npm run walls -- QQQ SPY` (en `frontend`, con el backend en marcha). El método está en la cabecera de `frontend/scripts/walls.ts`.

## Criterios, fijados antes de ver los resultados

- **Grande**: intensidad de al menos 0,8 (tamaño medio sobre la escala de la sesión).
- **Duradero**: 10 minutos o más en el libro al tocarlo.
- **Coincidente**: a menos de M del VWAP, de `VOL+`, de `VOL−` o de la Zero gamma.

No cambiarlos al repetir: se ajustarían a lo que salga.

## 2026-12-29: 57 sesiones con libro (33 de QQQ, 24 de SPY)

Libro parcial: solo IEX antes del 2026-11-09, NASDAQ e IEX desde entonces. Medida principal: barrera de 1M, contando el cierre de la vela del toque.

| Caso | Con muro | Comparación | Diferencia (IC 95 %) |
|---|---|---|---|
| Todos los muros, contra precio cercano | 79,0 % de 472 | 77,1 % de 868 | +2,0 [−4,8, +7,8] |
| Grande | 78,3 % de 368 | 77,2 % de 728 | +1,1 [−6,4, +7,8] |
| Duradero | 4 toques | 24 | no se puede medir |
| Grande y duradero | 3 toques | 17 | no se puede medir |
| Sobre el VWAP | 73,7 % de 38 | 62,9 % de 70 | +10,8 [−21,1, +42,3] |
| Sobre un nivel del GEX | 80,7 % de 140 | 79,1 % de 220 | +1,6 [−13,7, +16,1] |
| VWAP con muro, contra VWAP sin muro | 8 de 8 | 81,6 % de 309 | muy pocos toques |
| Nivel del GEX con muro, contra sin muro | 89,4 % de 66 | 82,1 % de 1.594 | +7,3 [−0,5, +14,0] |

Ningún caso muestra una ventaja firme. La única pista es el muro sobre el VWAP (empezando en la vela siguiente, +22,3 [+0,3, +47,5]), con pocos toques y entre muchas comparaciones: repetir con dos o tres meses más de libro.

El porcentaje respetado no dice nada por sí solo: un precio sin muro da casi lo mismo. En la primera pasada, el número redondo sin muro dio 78,4 % de 3.023 toques y el VWAP 79,3 % de 356.
