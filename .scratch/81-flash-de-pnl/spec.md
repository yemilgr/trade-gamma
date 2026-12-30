# 81 · Flash de P&L

Status: implemented; pending a check with a real holding in PAPER

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Flash de P&L**, **Tenencia**). Todo el texto de la UI, en inglés (ADR 0001).

## Problema

El P&L de una tenencia cambia en silencio: hay que mirar su fila para saber que una call pasó de +10% a +20%.

## Solución

Decisiones acordadas con el usuario (2026-12-30):

1. **Un flash** breve (1,6 s), verde en ganancia y rojo en pérdida, cada vez que el P&L no realizado alcanza un escalón de %, en acciones, futuros y opciones.
2. **Dónde**: la fila de la tenencia y sus gráficos, con los bordes iluminados y una etiqueta (`SPY 06 Nov 26 650 C +20%`). Una opción, en el gráfico de su contrato y en el de su subyacente; un futuro, solo si su vencimiento es el que sigue el gráfico.
3. **Escalones**, iguales en ganancia y en pérdida, editables en Settings → Notifications junto al interruptor `P&L flashes` (encendido al principio):

   | Tipo | `Slow` | `Normal` (al principio) | `Aggressive` |
   |---|---|---|---|
   | Opciones | cada 25 hasta 100, luego cada 50 | cada 10 hasta 100, luego 125, 150 y cada 50 | cada 5, también pasado el 100 |
   | Acciones | 2, 5 y cada 5 | 1, 2, 3, 5, 7.5, 10 y cada 5 | cada 0.5 hasta 5, luego cada 1 |
   | Futuros | 0.5, 1 y cada 1 | cada 0.25 hasta 1, luego 1.5, 2 y cada 1 | cada 0.1 hasta 1, luego cada 0.25 |

   Cada tipo tiene un desplegable con esos ritmos, que dicen de cuánto en cuánto suben, y `Custom`, que deja escribir los escalones. Solo se guardan los escalones: el ritmo es el que coincide con ellos, y `Custom` si no es ninguno.

   Tras el último se repite la distancia entre los dos últimos; uno solo vale por sus múltiplos. El % es el de la columna `Unrealized (%)`: en futuros, sobre el valor nocional.
4. **Solo al alejarse de cero.** Un salto de varios escalones es un flash, el del más alto. Un escalón se rearma cuando el P&L vuelve al anterior (el primero, a cero).
5. **Sin falsos flashes**: lo primero que se oye al cargar, de una tenencia nueva, tras datos viejos, de otra cuenta o con otros escalones solo sirve de base. Al cambiar la cantidad o el precio medio se espera 3 s, porque el coste y el P&L en vivo llegan por separado y el % puede salir mal un instante.
6. En un replay los gráficos no hacen flash; las filas sí.

Fuera: sonido, popup, voz y marcar el tab de una tenencia que no se ve.

## Construcción

Solo la página, más la clave `pnl-flash` en el estado guardado. El modelo, puro y con tests, en `frontend/src/pnlFlash.ts`.
