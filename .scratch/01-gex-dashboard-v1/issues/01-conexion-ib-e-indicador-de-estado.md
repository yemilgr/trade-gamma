# 01 — Conexión a IB e indicador de estado

Status: ready-for-agent
Blocked by: none

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §3, §4, §5, §7.1 y §8.4. Vocabulario: SPEC §2.

## Qué construir

El esqueleto del proyecto, recorrido de punta a punta por un primer camino completo:

- El backend arranca, se conecta a TWS o IB Gateway descubriendo el puerto (con el mismo patrón que trade-kit) y se reconecta solo si IB se cae.
- El backend publica el estado de la conexión.
- La UI muestra ese estado en la barra superior y lo cambia en cuanto se abre o se cierra TWS.

Incluye:

- **Backend:** proyecto `uv` (Python ≥ 3.12) con FastAPI y uvicorn en `127.0.0.1`. Un único bucle asyncio, y la conexión a IB se abre en el `lifespan`.
- **Configuración:** se lee del `.env`, y hay un `.env.example` con todas las variables de §5, aunque algunas aún no se usen.
- **Frontend:** app Vite con React y TypeScript, con proxy hacia `/api` y `/ws`. Tema oscuro base y una barra superior que de momento solo tiene el indicador.

La recuperación completa tras un corte (volver a suscribir lo que estaba abierto, que la UI reconecte el WebSocket sola, los `503`) es del ticket 11.

## Criterios de aceptación

- [ ] `uv run main.py` arranca el backend en `127.0.0.1:API_PORT`.
- [ ] El backend prueba los puertos 7497, 7496, 4002 y 4001, y se conecta con `IB_CLIENT_ID` (por defecto 11) al primero que escucha. No hay `IB_PORT`.
- [ ] Si IB se desconecta, el backend reintenta esperando 1, 2, 4… hasta 60 s entre intentos, y se reconecta solo cuando TWS vuelve.
- [ ] `GET /api/health` devuelve el estado de IB (`connected` / `disconnected`).
- [ ] El WebSocket `/ws` envía un mensaje `status` al conectar y cada vez que cambia el estado de IB.
- [ ] La UI muestra "Activo" (verde) con IB conectado, "IB desconectado" (ámbar) cuando IB cae, y "Sin backend" (rojo) si el WebSocket no está abierto.
- [ ] Hay tests con un `ib_async.IB` falso, como el de trade-kit, que cubren el descubrimiento de puerto, la reconexión con esperas crecientes y el mensaje `status`.
- [ ] `CLAUDE.md` explica cómo arrancar el backend y el frontend y cómo correr los tests.
- [ ] Pasan `uv run pytest`, `tsc --noEmit` y eslint.
