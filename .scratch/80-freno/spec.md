# 80 · Freno

Status: implemented; pending the PAPER check (below)

Dos reglas opcionales que rechazan Aperturas por cómo va el día, junto al Límite de pérdida diaria. Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Freno**, **Pausa por racha**, **Máximo de Aperturas**, **Ida y vuelta**, **Scratch**, **Entrada en espera**). ADR nuevo: [0040](../../docs/adr/0040-a-trading-brake-the-user-cannot-loosen-the-same-day.md). Todo el texto de la UI, en inglés (ADR 0001).

## Problema

El Límite de pérdida diaria solo frena cuando ya se ha perdido el dinero. Nada frena la revancha tras varias pérdidas seguidas ni el exceso de operaciones.

## Solución

Decisiones acordadas con el usuario (2026-12-30):

1. **Dos reglas independientes**, cada una apagada por defecto: la Pausa por racha y el Máximo de Aperturas. Basta con que salte una. Nunca frenan un Cierre, un Cierre de la mitad ni una Orden de protección.
2. **Cuenta toda la cuenta conectada**, también lo hecho en TWS. Paper y live, por separado.
3. **El día es la fecha ET**, también para los futuros: a medianoche ET todo vuelve a cero, incluida una pausa en curso.
4. **Pérdida**: una Ida y vuelta cerrada hoy con P&L neto negativo que no es Scratch. Se ordenan por su cierre. El Scratch ni suma ni corta la racha; solo la corta una ganadora. Un parcial no cuenta con la tenencia abierta. Dos tenencias que se cierran a la vez son dos.
5. **Pausa**: con N pérdidas seguidas o más, dura los minutos configurados desde el cierre de la última. Al terminar, la racha sigue: otra pérdida empieza otra pausa. Una pérdida durante la pausa la reinicia. Una ganadora corta la racha, pero no la pausa en curso.
6. **Apertura gastada**: cada orden de entrada con algo ejecutado hoy, una vez aunque se llene a trozos. Añadir a una tenencia cuenta. Una orden cancelada sin ejecutar, no.
7. **Entradas en espera y el máximo**: cada una reserva un hueco, que se libera si se cancela. Si las gastadas llegan al máximo, se cancelan las que esperan.
8. **Entradas en espera y la pausa**: al empezar, se cancelan y no vuelven solas. Una ejecutada en parte se deja, para no quitarle el stop.
9. **Aumentar una entrada pendiente**: se rechaza durante la pausa. Con el máximo alcanzado se permite, porque es la misma orden.
10. **Si faltan datos**, con alguna regla activa se rechaza la Apertura hasta que IB dé las ejecuciones del día. Tras un cierre se espera su P&L 30 s como mucho; después, esa Ida y vuelta se salta, igual que las `Incomplete`.
11. **No hay botón para saltárselo.** En LIVE, aflojar un ajuste (subir N o el máximo, acortar la pausa, apagar una regla) vale desde el día siguiente. Endurecerlo vale al instante, tras confirmar `You can't loosen this until tomorrow`. En PAPER todo vale al instante. Sin cuenta conectada se trata como LIVE.
12. **El Límite de pérdida diaria no cambia**: se puede seguir subiendo en el día.

## Ajustes

En Settings → Trading → General, bajo el Límite de pérdida diaria:

| Ajuste | Campo / entorno | Valores | Por defecto |
|---|---|---|---|
| `Losing streak` | `brake_losing_streak` / `BRAKE_LOSING_STREAK` | entero de 1 a 1000, u `off` | `off` |
| `Pause (minutes)` | `brake_pause_minutes` / `BRAKE_PAUSE_MINUTES` | 1 a 1440 | 30 |
| `Max opens per day` | `brake_max_opens` / `BRAKE_MAX_OPENS` | entero de 1 a 1000, u `off` | `off` |

Vacío toma el valor del entorno. Un valor más flojo se guarda y se muestra como `Applies tomorrow`, con el que rige hoy al lado.

## Pantalla

- **Cabecera de la cuenta**, con los límites: `Losses in a row 2/3` y `Opens 4/6` (`off` si está apagada); en pausa, `Paused until 11:42 ET`. Con Entradas en espera, `Opens 4/6 (1 waiting)`.
- **Diálogo y gráfico**: la Apertura preparada se conserva, y su vista previa y su envío se rechazan con el motivo:
  - `Paused until 11:42 ET after 3 losses in a row; order not sent`
  - `Max opens per day reached (6 of 6); order not sent`
  - `Trading Brake can't be checked yet: waiting for today's executions from IB`
- **Popups**: al empezar una pausa y al alcanzar el máximo. Ninguno al terminar la pausa. Tampoco se repiten al reiniciar el backend.
- **Entrada en espera cancelada**: el aviso de siempre (`entry_cancelled`), con el motivo.

## Diseño

- **El cálculo es puro**: de las Idas y vueltas, las órdenes de entrada, los ajustes en vigor y la hora sale el estado del Freno (racha, fin de la pausa, Aperturas gastadas y reservadas). No se guarda, así que un reinicio o una ejecución corregida dan lo mismo.
- **Sale del Diario** (`trade_journal.py`, `round_trips.py`), que ya tiene las ejecuciones de la cuenta. La regla del Scratch (0,1R) está también en `frontend/src/tradeJournal.ts`: las dos deben coincidir.
- **Las órdenes** se distinguen por su `permId`, que el Diario guarda con cada ejecución. Una orden de TWS puede no tener `orderId`.
- **Se comprueba donde el Límite de pérdida diaria** (`orders.py`: acciones, futuros, opciones y la cadena manual) y al aumentar una entrada (`refuse_open`), donde solo rige la pausa.
- **`EntryWatch`** cancela las Entradas en espera, como ya hace con el Límite de pérdida diaria, con los motivos `losing_streak` y `open_limit`.
- **Una Apertura enviada y aún sin ejecutar** (una `LMT` normal) también reserva hueco: si no, varias seguidas pasarían del máximo. La pausa no la cancela, como tampoco lo hace hoy el Límite de pérdida diaria.
- **Lo que rige hoy** se guarda en el backend con su fecha ET: empieza el día con los valores elegidos, y cada cambio fuera de PAPER deja el más estricto de cada campo. En LIVE manda eso; en PAPER, el valor elegido. Así tampoco se afloja reiniciando ni cambiando el entorno, y lo probado en PAPER no endurece LIVE.
- El R de una Ida y vuelta puede llegar algo después de su cierre: una pérdida puede pasar entonces a Scratch y terminar la pausa.

## Fuera de alcance

- Límites por ticker, por Setup o por franja horaria.
- Frenar tras una racha de ganancias o al devolver beneficios.
- Impedir Aperturas en TWS: la app solo las cuenta.
- Que el Compañero sepa del Freno.

## Tests

- Backend: racha con Scratch, ganadora, parcial, cierres simultáneos, `Entry unknown` e `Incomplete`; pausa que se reinicia y que cruza medianoche; orden llenada a trozos, añadido e inversión; huecos reservados y liberados; datos que faltan y plazo de 30 s; aflojar y endurecer en LIVE, PAPER y sin conexión, también tras reiniciar; un Cierre nunca se rechaza.
- Frontend: textos de la cabecera, `Applies tomorrow`, la confirmación y los popups sin repetir.

## Comprobar en PAPER

- [ ] Con `Losing streak` 1 y `Pause` 2, una pérdida rechaza la siguiente Apertura y a los 2 minutos la admite.
- [ ] Durante la pausa, Close, Close Half y mover un stop funcionan.
- [ ] La pausa cancela una Entrada en espera y su aviso dice por qué.
- [ ] Una pérdida y una Apertura hechas en TWS cuentan.
- [ ] Una orden llenada en varias ejecuciones gasta una sola Apertura.
- [ ] Reiniciar el backend en plena pausa la conserva.
