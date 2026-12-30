# TradeGamma

Dashboard local que dibuja el mapa de **gamma exposure (GEX)** de cualquier ticker con opciones (ETFs, acciones, índices) sobre su gráfico de velas, con datos de Interactive Brokers. También permite operar desde el gráfico.

Backend en FastAPI con [ib_async](https://ib-async.readthedocs.io/); frontend en React, Vite y TypeScript con Lightweight Charts. La interfaz está en inglés.

![Gráfico de QQQ con las barras de GEX, los niveles mayores y los indicadores](docs/screenshots/gex.png)

> [!WARNING]
> La conexión con IB **no es de solo lectura**: la app envía órdenes a la cuenta que tengas abierta en TWS o IB Gateway. Para probarla, usa una cuenta *paper*.

## Requisitos

- **TWS o IB Gateway** abierto y con la API activada. El backend prueba los puertos 7497 y 7496 (TWS) y después 4002 y 4001 (Gateway); no hay ajuste de puerto.
- Suscripciones de datos de mercado en IB para lo que quieras ver. El mapa de liquidez necesita datos de profundidad (Level 2) y solo muestra la liquidez de las bolsas contratadas.
- [uv](https://docs.astral.sh/uv/) (instala Python 3.13) y Node.js con npm.
- macOS, para la app de escritorio.
- Para el **Companion**, [Claude Code](https://claude.com/claude-code) instalado y con la sesión iniciada en tu suscripción. Es opcional: sin él, el resto funciona igual.

## Primeros pasos

```bash
cd backend
uv sync
cp .env.example .env    # IB_HOST, IB_CLIENT_ID, API_PORT…

cd ../frontend
npm install
```

`IB_CLIENT_ID` tiene que ser distinto del de cualquier otra aplicación conectada al mismo TWS. Muchos valores de `.env` se pueden cambiar después desde **Settings** (`⌘,`).

## Abrir la aplicación

### En el navegador

Desde la raíz del repo:

```bash
./app.sh start              # arranca backend y frontend en segundo plano y abre el navegador
./app.sh start --no-open    # sin abrir el navegador
./app.sh start --prod       # compila el frontend y lo sirve el backend, sin Vite
./app.sh status
./app.sh restart            # o restart --prod: compila antes de parar, y si falla no para nada
./app.sh stop
```

La app queda en <http://127.0.0.1:5173> y la API en <http://127.0.0.1:8000>; con `--prod`, ambas en <http://127.0.0.1:8000>. Los logs están en `.run/`. Sin TWS ni Gateway la app arranca igual, desconectada de IB, hasta que haya uno.

### Como app de escritorio (macOS)

```bash
./build-app.sh          # siguiente versión menor (0.1, 0.2…)
./build-app.sh major    # siguiente versión mayor
```

Genera `TradeGamma.app` y la instala en `/Applications`, sustituyendo la anterior (ciérrala antes). Cada build crea un tag de git con su versión. Al abrir la app arranca su backend; al cerrar la ventana o con `⌘Q`, se detiene. Con un trail gestionado activo pregunta antes: al cerrarla, el stop queda en IB pero deja de seguir al precio.

La app de escritorio tiene su propio `.env` y su propia base de datos en `~/Library/Application Support/TradeGamma`, y su log en `~/Library/Logs/TradeGamma`.

## Primer uso

1. Escribe un ticker (o `⌘K`) para abrirlo.
2. Pulsa **Load GEX** o **Load liquidity** en la leyenda del gráfico. Abrir un ticker no pide a IB la cadena de opciones ni el libro hasta que lo cargas.
3. Si quieres que un ticker se grabe siempre, haya o no un gráfico abierto, añádelo en **Settings** (GEX recording y Liquidity).
4. Para operar, configura antes **Settings → Trading**: sin *Daily Loss Limit* no se abre nada.

## Funciones principales

### Mapa de GEX

- Barras de GEX neto por strike, con métrica `VOL` (volumen del día) u `OI` (open interest).
- Niveles mayores positivo y negativo de los dos primeros vencimientos, zero gamma y movimiento esperado.
- Net GEX total y por vencimiento.
- Las fotos se graban: puedes volver a sesiones y perfiles anteriores.

### Mapa de liquidez y burbujas

Muros de órdenes en espera detrás de las velas (o mapa de puntos) y burbujas con las ejecuciones de más volumen de la sesión, separadas por compra, venta, intermedias y fuera de bolsa.

![Muros de liquidez y burbujas en una sesión pasada de QQQ](docs/screenshots/liquidity.png)

### Gráficos, indicadores y dibujos

- De 1 a 6 gráficos en columnas o filas, con sincronización opcional de intervalo, indicadores, GEX y liquidez.
- Un clic en una posición, una orden, una operación del día o un ticker de la watchlist lo carga en el gráfico activo. Con `⌘Clic`, enfoca el gráfico que ya lo muestra o, si no, lo abre en uno vacío o nuevo (con los seis ocupados, en el activo).
- Indicadores: VWAP y sus bandas, medias móviles, EMA Cloud, CVD, RVOL, máximo y mínimo del día anterior, rango de apertura y niveles de ATR.
- Velas de pre-market (desde las 4:00 ET) opcionales.
- Dibujos: línea horizontal, línea de tendencia, rectángulo, regla y posición larga o corta (un plan, no una orden).
- Temas: Midnight, Slate, Mono, Daylight, Sora, Pastel y Deep.

![Dos gráficos, QQQ y SPY](docs/screenshots/layout.png)

### Watchlist y lanzador de tickers

Lista única de tickers con último precio y cambio del día, y un buscador que recuerda los recientes.

| Watchlist | Lanzador (`⌘K`) |
| --- | --- |
| ![Watchlist a la derecha de los gráficos](docs/screenshots/watchlist.png) | ![Lanzador de tickers](docs/screenshots/launcher.png) |

### Cuenta

Cajón inferior (`⌥A`) con el modo de la cuenta (paper o live), saldo, P&L del día, tenencias y órdenes activas, incluidas las puestas desde TWS u otras aplicaciones.

![Cajón de la cuenta paper con el resumen de operaciones del día](docs/screenshots/account.png)

### Trading

- **Abrir:** Open Long y Open Short de acciones; Buy Call y Buy Put, con selección de contrato automática o manual. Se ajustan en un diálogo o en el gráfico, según **Open … from** en **Settings** → Trading; las opciones, en el gráfico solo con la selección automática, con su stop y su take profit a precios del subyacente. La cantidad sale del presupuesto (o del riesgo, en acciones) si no la escribes.
- **Cerrar:** todo, la mitad o un porcentaje de la tenencia.
- **Proteger:** stop loss y take profit (bracket), stop de break-even, trailing desde break-even, y stop, take profit o trailing con un atajo y un clic en el gráfico. El trailing lo mueve la app mientras está abierta (`Hand to IB` lo pasa a un `TRAIL` de IB).
- **Modificar:** arrastra la línea de una orden para cambiar su precio; cambia su cantidad desde la línea o la lista de órdenes.
- **Límites de riesgo:** presupuesto por apertura y límite de pérdida diaria, aplicados en el backend.

Las ejecuciones de la cuenta se marcan en el gráfico con ▲ (compra) y ▼ (venta).

Antes de enviar, el diálogo de apertura muestra el precio, el coste y, si están configurados, el stop loss y el take profit:

| Open Long (`Ctrl L`) | Buy Call (`Ctrl C`) |
| --- | --- |
| ![Diálogo Open Long de QQQ](docs/screenshots/open-long.png) | ![Diálogo Buy Call de QQQ](docs/screenshots/buy-call.png) |

### Companion

Un panel a la derecha en el que Claude mira el precio, el GEX, el volumen, los muros y tus tenencias, y recomienda según tu **playbook**. Solo aconseja: no tiene herramientas y no puede enviar, cambiar ni cancelar órdenes.

- **Gasta los límites de tu suscripción de Claude**, los mismos que usas para chatear o programar. No usa API key ni factura por tokens.
- Arranca apagado cada vez que abres la app. Apagado no hace ninguna llamada.
- Encendido, se despierta solo en la sesión regular con cruces de niveles, muros nuevos, RVOL alto, ejecuciones, el precio cerca de un stop o take profit y una revisión periódica de lo que tienes abierto. También puedes pedirle **Analyze now**, un **Pre-market brief** o preguntarle.
- Los límites de las llamadas automáticas están en **Settings → Companion**.
- Las recomendaciones sobre una tenencia (`Take partial`, `Close`, `Move stop`) suenan y salen como popup, según los ajustes de **Alerts**.
- El playbook es `playbook.md`, junto a la base de datos (`backend/data/`, o `~/Library/Application Support/TradeGamma` en la app de escritorio). Edítalo con el botón **Playbook** del panel (⌘S guarda) o con tu editor; se relee en cada llamada.
- Cada recomendación queda registrada con lo que hizo el precio después, sin cantidades ni P&L. Márcala como **Useful** o **Not useful** para ver al final del día si ayuda.
- Cada vez que mira una tenencia, sus datos (sin número de cuenta ni saldos) se envían a Anthropic.

### Ajustes

`⌘,` abre la conexión con IB, lo que se graba, la liquidez, las velas, el log, el trading, el gráfico y los avisos.

![Ajustes de trading](docs/screenshots/settings.png)

## Atajos de teclado

La notación es la de Mac. En otros sistemas, `⌘` es `Ctrl` y `⌥` es `Alt`; los atajos escritos con `Ctrl` son `Ctrl` también en Mac. Dentro de la app, `⌘/` muestra la lista.

### Navegación y vista

| Atajo | Acción |
| --- | --- |
| `⌘K` | Cambiar de ticker |
| `A–Z` | Buscar el ticker que se escribe |
| `0–9` | Cambiar el intervalo |
| `⌘,` | Settings |
| `⌘/` | Ayuda de atajos |
| `⌥R` | Reiniciar la vista del gráfico |
| `⌥A` | Mostrar u ocultar la cuenta |
| `⌥⇧W` | Mostrar u ocultar la watchlist |
| `⌥W` | Añadir el gráfico a la watchlist |
| `⌥D` | Mostrar u ocultar los logs del backend |
| `⌥C` | Reconectar con IB |

### Capas

| Atajo | Acción |
| --- | --- |
| `⌥L` | Mapa de liquidez |
| `⌥B` | Burbujas |
| `⌥⇧E` | Pre-market |
| `⌘⌥H` | GEX, liquidez e indicadores |

### Varios gráficos

| Atajo | Acción |
| --- | --- |
| `⌥1`–`⌥6` | Activar el gráfico 1 a 6 |
| `Tab` / `⇧Tab` | Gráfico siguiente o anterior (con el foco en un gráfico) |
| `⌥Enter` o `⌥Clic` | Maximizar o restaurar un gráfico |
| `⌘Clic` en una fila | Abrir en su propio gráfico (Cuenta y watchlist) |

### Dibujos

| Atajo | Acción |
| --- | --- |
| `⌥H` | Línea horizontal |
| `⌥T` | Línea de tendencia |
| `⌥⇧R` | Rectángulo |
| `⌘` + arrastrar | Arrastrar una copia del dibujo |
| `⌘⌥⇧H` | Mostrar u ocultar los dibujos |

### Trading

Actúan sobre el gráfico activo.

| Atajo | Acción |
| --- | --- |
| `Ctrl L` | Open Long (acciones) |
| `Ctrl S` | Open Short (acciones) |
| `Ctrl C` | Buy Call |
| `Ctrl P` | Buy Put |
| `⌥S` | Colocar un stop con un clic; en el gráfico de un ticker, también el de sus opciones, al precio del subyacente |
| `⌥P` | Colocar un take profit con un clic; en el gráfico de un ticker, también el de sus opciones, al precio del subyacente |
| `⌥⇧S` | Colocar un trailing stop con un clic |
| `⇧C` | Descartar la orden previsualizada en el gráfico (no toca las ya enviadas) |
| `⌥⇧B` | Stop de break-even |
| `Space` | Cerrar la mitad de la tenencia |
| `⇧1`–`⇧9` | Cerrar del 10 % al 90 % |
| `⇧Esc` | Cerrar la tenencia entera |

> [!CAUTION]
> Estos atajos **envían la orden sin pedir confirmación**, en cuanto el cálculo está listo:
>
> | Atajo | Acción |
> | --- | --- |
> | `Ctrl ⇧ L` | Open Long (acciones) |
> | `Ctrl ⇧ S` | Open Short (acciones) |
> | `Ctrl ⇧ C` | Buy Call |
> | `Ctrl ⇧ P` | Buy Put |
> | `⇧T` | Transmitir la orden previsualizada en el gráfico, también en LIVE |

## Desarrollo

```bash
cd backend
uv run main.py        # API en 127.0.0.1:8000
uv run pytest

cd frontend
npm run dev           # Vite en 127.0.0.1:5173
npm test
npm run typecheck
npm run lint
```

## Más documentación

- [`docs/SPEC.md`](docs/SPEC.md): diseño y comportamiento.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): referencia módulo a módulo.
- [`GLOSSARY.md`](GLOSSARY.md): el vocabulario del proyecto.
- [`docs/adr/`](docs/adr/): decisiones de arquitectura.
