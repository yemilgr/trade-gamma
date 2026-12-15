# 03: Grabación de ADD y VOLD

**Qué construir:** las líneas de nivel 1 de `AD-*` y `VOL-*` de los dos mercados se abren durante la sesión regular con el backend conectado, esté el MIS encendido o no, y una tarea de fondo guarda cada 5 s el último `adv`, `dec`, `upVol` y `downVol` de cada mercado en la tabla nueva `internal_minute` del `Store` (una fila por mercado y minuto; no `internal_sample`, que `store.py` borra al arrancar). `GET /api/internals` y el mensaje `internals` los añaden a los minutos, con `recordedFrom`, el primer minuto grabado de la sesión. Los campos son los que confirmó el ticket 01: `bid` es `adv` / `upVol` y `ask` es `dec` / `downVol`, en acciones.

**Bloqueado por:** 01, 02

**Status:** ready-for-agent

- [ ] Graba solo en sesión; un corte deja un hueco, no se interpola.
- [ ] Un fallo del `Store` (`OSError`, `sqlite3.Error`) es un WARNING, no rompe la tarea.
- [ ] Sin `bid` ni `ask` no se graba nada (ni ceros).
- [ ] Las sesiones grabadas se leen después para sesiones pasadas.
- [ ] Pruebas con el `IB` falso: una muestra cada 5 s, inicio y fin con la sesión, el hueco, el WARNING, `recordedFrom`.
