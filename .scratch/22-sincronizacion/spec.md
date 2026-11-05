# 22 · Sincronización

Opciones en el desplegable **layout** para que, con más de un gráfico en pantalla, un cambio de intervalo o de capas hecho en el gráfico activo se aplique también a los demás. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**sincronización**, **capas**, **gráfico activo**, **disposición**). Sigue a la spec 17 (disposición de gráficos). Sin ADR: es fácil de revertir y no hay una alternativa sorprendente.

## Problema

Con varios gráficos del mismo ticker (o de tickers distintos que se comparan) hay que cambiar el intervalo, los indicadores y las capas del GEX y la liquidez gráfico por gráfico. Solo el cursor se sincroniza hoy (`CrosshairSync`).

## Solución

Una sección **Sync charts** al pie del panel del desplegable **layout**, con cuatro interruptores independientes:

| Interruptor | Lo que sincroniza (campos de `ChartConfig`) |
|---|---|
| **Interval** | `interval` |
| **Indicators** | `indicators` |
| **GEX** | `metric` y `gex` |
| **Liquidity** | `liquidity` (mapa, burbujas y sus parámetros) |

- Sin interruptor maestro ni atajo de teclado (los ⌥ están ocupados); se manejan solo desde el panel.
- La sección solo se ve con más de un gráfico en pantalla. El estado se conserva al pasar a un gráfico y volver.
- Por defecto, todos apagados: quien no los toca no ve ningún cambio.

## Comportamiento

- **Quién manda**: cualquier cambio del usuario en el gráfico activo, de un grupo con el interruptor encendido, se aplica a todos los gráficos de la disposición. No hay un líder fijo.
- **Todas las vías**: los desplegables **candles**, **gex**, **liquidity** e **indicators**, el diálogo de intervalo (dígitos) y los atajos ⌥L y ⌥B propagan igual.
- **Encender**: los demás gráficos adoptan de inmediato los valores del gráfico activo en ese grupo. **Apagar**: cada uno se queda como está y vuelve a ser independiente.
- **Gráficos ocultos**: los que `Layout.charts` guarda más allá de lo que muestra `kind` también reciben el cambio, para que no vuelvan desfasados. Con un gráfico maximizado, los demás (montados) lo reciben también.
- **Solo acciones del usuario**: las cargas no propagan. `chartLoaded` sigue escribiendo el intervalo y el ticker de cada gráfico por su cuenta; si uno falla al cargar el intervalo propagado, vuelve al suyo anterior (como hoy) y los demás se quedan con el nuevo.
- **Lo que un gráfico no puede dibujar**: se copia solo el encendido/apagado de un indicador. Cada gráfico muestra su propio aviso (`no volume`, `too few candles at 4h`) y su resumen nombra lo que dibuja. El interruptor del indicador no se desactiva en el gráfico activo por lo que pase en otro.
- **Intervalo**: aplicar el intervalo a cada gráfico mostrado es `applyInterval` de su `ChartViewHandle` (el que ya usan el menú y el diálogo): el ticker no cambia, las velas se piden de nuevo, y uno que ya tiene ese intervalo no pide nada. Un gráfico oculto solo cambia su `ChartConfig`.
- **Guardado**: los interruptores van en el `Layout` (`sync`, en `trade-gamma.layout`), leídos campo a campo: uno que falte o no sea un booleano está apagado, así que un layout guardado antes se lee con todos apagados.
- Todo el texto en inglés (ADR 0001).

## Fuera de alcance

- Sincronizar el ticker, la sesión o el perfil pasados y los dibujos.
- Un interruptor maestro o un atajo.
- Un gráfico que se excluya de la sincronización (todos o ninguno).
- Que apagar restaure lo que cada gráfico tenía antes de encender.
