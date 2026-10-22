# 10 — Fuera de horario

Status: ready-for-agent
Blocked by: 08

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §6, §7.1 (`reqMarketDataType(2)`), §7.4 y §11 (punto 2). Vocabulario: SPEC §2.

## Qué construir

Fuera del horario regular, en fines de semana y en festivos:

- **Con grabación.** Al abrir un ticker ves su última foto grabada y las velas de la última sesión, sin pedir opciones a IB.
- **Sin grabación.** Si el ticker nunca se ha grabado, se hace una carga única con los datos al cierre que da IB. Se graba como `frozen` y la UI muestra el aviso "cierre".
- **Cambio de vencimiento.** El 1.er vencimiento pasa al siguiente en la apertura de la sesión siguiente, no a las 16:00.

## Criterios de aceptación

- [ ] Fuera de horario no se piden opciones a IB si el ticker ya tiene alguna grabación.
- [ ] La carga única usa `reqMarketDataType(2)` y graba la foto con `data_mode = frozen`. Al terminar vuelve al tipo 1.
- [ ] La UI muestra el aviso "cierre" cuando el perfil es `frozen`.
- [ ] Las velas muestran la última sesión.
- [ ] El 1.er vencimiento cambia en la apertura siguiente.
- [ ] Se deja anotado en `## Comments` si el tipo 2 trae volumen, OI y greeks de las opciones (§11.2). Si no los trae, la UI muestra "sin datos" en vez de un perfil vacío.
- [ ] Hay tests con un reloj controlado que cubren: dentro y fuera de horario, el ticker con grabación y sin ella, y el cambio de vencimiento.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
