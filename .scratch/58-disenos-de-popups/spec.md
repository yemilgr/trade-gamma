# 58. Diseños de los popups

Estado: implementado.

El popup tenía el fondo `--panel`, casi igual al de la app, y se veía poco. Se elige su diseño en **Settings > Notifications > Popup design**, en una lista desplegable. Se aplica al guardar. UI en inglés (ADR 0001).

| Diseño | Aspecto |
| --- | --- |
| **Solid** (de partida) | Fondo del color del tipo, texto casi negro |
| Tinted | Fondo teñido del color del tipo, borde del color |
| Inverted | Fondo claro en los temas oscuros y oscuro en los claros, barra del color |
| Glow | Borde y halo del color del tipo |
| Classic | El de antes |

- **Preview**, junto a la lista, saca un popup de muestra de cada tipo con el diseño, la posición, el tamaño y la duración elegidos aún sin guardar. Se van al cerrar el diálogo.
- Vale para todos los popups: alertas, fills, rechazos y los demás avisos.
- Se guarda en la clave `toasts` (`style`) del estado guardado; sin él, Solid.
