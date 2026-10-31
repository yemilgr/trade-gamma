# 16 — App de escritorio

Fecha: 2026-10-31 · Status: needs-triage (prototipo, en `main`)

Vocabulario: [`GLOSSARY.md`](../../GLOSSARY.md). Parte de [`docs/SPEC.md`](../../docs/SPEC.md) (v1), que se actualiza si el prototipo se queda: §5 (configuración) y la puesta en marcha.

## Problema

Para usar el dashboard hay que tener un clon del repo con `uv` y `npm` y lanzar `./app.sh start`, que deja dos servidores en segundo plano (el backend y el servidor de desarrollo de Vite) y abre una pestaña del navegador. Cerrar la pestaña no apaga nada: los servidores siguen corriendo, conectados a IB, hasta que alguien ejecuta `./app.sh stop`. Y el dashboard queda como una pestaña más del navegador, no como una aplicación propia.

## Solución

Una **app de macOS**, **TradeKit** (`TradeKit.app`), que contiene el backend y el frontend ya compilado. Al abrirla, arranca el backend y muestra el dashboard en una ventana propia. Al cerrar esa ventana, o al salir con ⌘Q, apaga el backend (desconectándose de IB) antes de terminar.

- Una sola ventana nativa con **pywebview** (WKWebView, el motor de Safari), y el backend en un hilo del mismo proceso. No hay procesos hijos que puedan quedar huérfanos.
- El backend sirve también el frontend compilado (`frontend/dist`), desde el mismo origen que `/api` y `/ws`. El frontend no cambia: ya usa rutas relativas.
- **PyInstaller** lo empaqueta en un `.app` en modo carpeta (`onedir`). `./build-app.sh` hace todo el build.
- Cada build es una **versión** nueva, `0.1`, `0.2`… (`1.0` con `./build-app.sh major`), que se ve en el título de la ventana y queda como tag de git.
- TWS o IB Gateway siguen siendo aparte: la app no los incluye ni los arranca, igual que `app.sh`.

## Historias de usuario

1. Como trader, quiero abrir el dashboard con doble clic en una app, sin terminal ni navegador.
2. Como trader, quiero que al cerrar la ventana o salir con ⌘Q se apague el backend y se desconecte de IB, para no dejar procesos ni el client ID ocupados.
3. Como trader, quiero que la app recuerde mis tickers recientes, el intervalo y las capas entre una apertura y otra, como hace el navegador.
4. Como trader, quiero que la app guarde las grabaciones, la caché de velas y los dibujos en un sitio fijo y fuera de la app, para no perderlos al reconstruirla.
5. Como trader, quiero ver «starting TradeKit…» mientras arranca el backend, y si no arranca, un mensaje que me diga dónde está el log.
6. Como trader, quiero que abrir la app una segunda vez no levante un segundo backend.
7. Como trader, quiero saber qué versión de la app tengo abierta, y que cada build tenga una nueva sin tener que acordarme de subirla.
8. Como desarrollador, quiero seguir usando `./app.sh` y `uv run main.py` como hasta ahora, y poder tenerlos en marcha a la vez que la app.

## Decisiones de implementación

### Decisiones clave

| Decisión | Alternativa descartada | Motivo |
| --- | --- | --- |
| pywebview, con el backend en un hilo del mismo proceso | Tauri o Electron con el backend como proceso aparte (*sidecar*) | Un solo proceso: el backend no puede quedar huérfano. Con Tauri o Electron hay que matarlo a mano al salir, y el `onefile` de PyInstaller es un lanzador cuyo hijo sobrevive a un `kill()`. Además, no añade Rust ni Node al empaquetado, y respeta la regla de un único event loop para uvicorn e ib_async |
| PyInstaller en modo carpeta (`onedir`) | `onefile` | `onefile` se descomprime en una carpeta temporal en cada arranque (más lento) y deja un proceso lanzador delante del real |
| El backend sirve `frontend/dist` (`create_app(…, frontend=)`) | Cargar el HTML desde un `file://` o con el servidor HTTP de pywebview | Mismo origen que `/api` y `/ws`: no hacen falta CORS, proxy ni cambios en el frontend |
| Puerto fijo, **8765** (`API_PORT` en el `.env` de la app lo cambia) | Un puerto libre al azar en cada arranque | `localStorage` va por origen, y el puerto forma parte del origen: con un puerto al azar se perderían los recientes, el intervalo y las capas en cada arranque. Distinto del 8000 para no chocar con el backend de desarrollo |
| Datos en `~/Library/Application Support/TradeKit/` (el `.env` y `data/gex.sqlite`); el log en `~/Library/Logs/TradeKit/TradeKit.log` | Junto al ejecutable, como ahora en `backend/` | Un `.app` firmado no se puede modificar, y se reemplaza entero al reconstruirlo |
| La app arranca con la base de datos vacía; copiar la del repo es un paso manual | Copiarla o compartirla automáticamente | Es un prototipo. Compartir el mismo SQLite con el backend de desarrollo funcionaría, pero los dos grabarían las mismas fotos |
| El backend se apaga **dentro** del evento `closing`, en el hilo principal, con la ventana ya oculta | Cancelar el cierre, apagar el backend en otro hilo y cerrar la ventana después | ⌘Q termina el proceso con `exit()` sin volver de `webview.start`, así que hay que apagar antes de dejarlo ir. Cancelar el cierre también cancelaría un cierre de sesión o un apagado del Mac (AppleScript recibía «User canceled») |
| Una sola instancia, con un `flock` en la carpeta de datos | Ninguna protección | Desde Finder, macOS ya activa la instancia abierta, pero lanzando el binario a mano habría dos backends compitiendo por el puerto y el client ID |
| Mismo client ID (11) que el backend de desarrollo | Uno propio para la app | Los dos contra IB a la vez duplicarían las líneas de mercado de las watchlists (el límite de 100 líneas se comparte con TWS y trade-kit). Si coinciden, el segundo se queda «IB disconnected» y reintenta, y su arranque espera los 10 s del intento fallido (comprobado el 2026-10-31: error 326). Se puede cambiar con `IB_CLIENT_ID` en el `.env` de la app |
| Todo se llama TradeKit: el `.app`, la carpeta de datos, el log y el bundle id (`local.tradekit`) | Cambiar solo el nombre visible y dejar las rutas de trade-gamma | El repositorio también pasará a llamarse TradeKit. Las carpetas de antes del nombre (`Application Support/trade-gamma`, `Logs/trade-gamma` y `WebKit/local.trade-gamma`, el almacenamiento de la ventana, que va por el bundle id) se mueven solas la primera vez que la app arranca sin las suyas (`move_old_folders`), así que no se pierden las grabaciones, ni los recientes, el intervalo y las capas |
| Versiones `mayor.menor`; cada build sube la menor, y `major` pasa a la siguiente mayor `.0` | SemVer con parche, o un número de build | Es para uso propio: solo hace falta saber cuál es la última y en qué orden van |
| La versión se calcula a partir del último tag `v<mayor>.<menor>`, y un build que termina bien etiqueta HEAD con la suya | Un archivo `VERSION` que el build sube y del que hace commit | Sin commits de versión en un `main` lineal, y `git checkout v0.3` da el código de esa versión. Un build fallido no gasta versión. Si se construye con cambios sin commit, el mensaje del tag lo dice y el script avisa |
| Icono generado desde `favicon.svg` en el build (Quick Look, `sips` e `iconutil`) | Un `.icns` dibujado y versionado | No hay que mantener otro archivo; el favicon ya es el logo |
| Firma ad-hoc (la de PyInstaller) | Developer ID y notarización | Es para uso propio en este Mac: Gatekeeper no pone en cuarentena lo que se compila aquí |

### Backend

- `create_app(connection, now, sleep, frontend=None)`: con `frontend`, monta esa carpeta en `/` (`StaticFiles(html=True)`) después de las rutas, para que `/api` y `/ws` tengan prioridad. Sin `frontend` no cambia nada.
- `Config.from_env(env_file=ENV_FILE)`: el `.env` del que leer. La app pasa el suyo.
- `main.py`:
  - `server(config, frontend=None, log_config=LOGGING_CONFIG)` devuelve el `uvicorn.Server`, con la app como *factory* (`factory=True`), para que se construya al empezar a servir, sobre el loop en marcha, como hasta ahora.
  - `setup_logging(config, **handlers)` configura el log. La app lo dirige a un archivo y pasa `log_config=None`, para que los logs de uvicorn vayan al mismo archivo.
  - `uv run main.py` sigue igual.

### App (`backend/desktop.py`)

- Al arrancar:
  - hace `chdir` a la carpeta de datos (así `GEX_DB_PATH` y cualquier otra ruta relativa del `.env` se resuelven ahí);
  - lee la configuración de su `.env`, con el puerto 8765 salvo que `API_PORT` diga otra cosa;
  - toma el `flock`: si otra instancia lo tiene, registra un WARNING y sale con código 1.
- `Backend` ejecuta `asyncio.run(server.serve())` en un hilo `daemon`, porque Cocoa necesita el hilo principal para la ventana.
  - `wait_until_serving()` espera a que `server.started` sea cierto, o devuelve falso si el hilo termina antes (por ejemplo, con el puerto ocupado).
  - `stop()` pone `should_exit` a cierto, que es lo que hace el manejador de SIGTERM de uvicorn: termina el lifespan (el planificador se detiene y se desconecta de IB) y espera como mucho 15 s.
- La ventana: 1440×900, tamaño mínimo 900×600, fondo `--bg` para que no parpadee en blanco, texto seleccionable como en el navegador, y `private_mode=False`.
  - El almacenamiento lo guarda WebKit según el bundle id, en `~/Library/WebKit/local.tradekit`. El `storage_path` de pywebview no se usa en macOS.
  - El título de la ventana es `TradeKit 0.3`: el nombre y la versión (`version()`, el archivo `VERSION` del bundle; `dev` sin empaquetar).
  - Empieza mostrando «starting TradeKit…». Cuando el backend sirve, carga `http://127.0.0.1:8765/`; si no arranca, muestra «The backend didn't start» con la ruta del log.
- Cerrar la ventana y ⌘Q pasan por el mismo evento `closing`: la ventana se oculta (`orderOut_`, desde el hilo principal) y el backend se apaga; después, la app termina.

### Build

- `backend/TradeKit.spec`, la receta de PyInstaller:
  - `desktop.py` y `../frontend/dist` (como `frontend/`);
  - todos los submódulos de uvicorn, porque elige por nombre sus protocolos, su loop y su lifespan;
  - el archivo de versión (`TRADEKIT_VERSION_FILE`) y el icono (`TRADEKIT_ICON`), que le pasa `build-app.sh`;
  - `BUNDLE` con el nombre TradeKit, el bundle id `local.tradekit` (`desktop.BUNDLE_ID`) y `NSAllowsLocalNetworking`.
- El grupo de dependencias `desktop` (`pywebview`, `pyinstaller`). `uv sync` no lo instala por defecto.
- `./build-app.sh [major]`: calcula la versión, ejecuta `npm run build`, escribe `.build/VERSION`, genera el icono, ejecuta `uv run --group desktop pyinstaller` → `dist/TradeKit.app` (unos 41 MB, `CFBundleShortVersionString` y `CFBundleVersion` con la versión) y crea el tag anotado `v<versión>`. Después instala la app en `/Applications/TradeKit.app`: borra la anterior y copia la nueva con `ditto`, que conserva la firma, para que el Dock, Spotlight y Launchpad abran siempre la última versión. Si TradeKit está abierta, el script no hace nada y lo avisa, porque el build reemplaza la app. Los archivos intermedios van a `.build/`. Tanto `dist/` como `.build/` están en `.gitignore`.

## Decisiones de pruebas

- `test_api.py`:
  - con `frontend`, `/` y `/assets/…` sirven sus archivos, y `/api/health` y `/ws` responden igual;
  - sin `frontend`, `/` da 404.
- `test_config.py`: `from_env` lee el `.env` que se le pasa.
- La ventana y PyInstaller no tienen pruebas automáticas. Se comprobó a mano, con el `.app` construido:
  - arranca, sirve la página, y la UI abre `/ws` y pide `/api/…`;
  - salir con un Apple event (`osascript -e 'quit app "TradeKit"'`, lo mismo que ⌘Q) registra «Application shutdown complete» y «The backend stopped», el proceso termina en ~1 s y el puerto queda libre;
  - una segunda instancia (el binario lanzado a mano) sale con 1, con el WARNING.

## Pendiente de comprobar a mano

- Que cerrar la ventana con el botón rojo apague el backend igual que ⌘Q. Usa el mismo evento, pero no se pudo probar sin permisos de accesibilidad.
- Los atajos dentro de WKWebView: ⌘K, ⌘/, ⌥R/⌥L/⌥B/⌥H/⌥T, Escape, Supr, y que el menú de la app no se quede ninguno.
- Copiar y pegar en el lanzador. pywebview crea un menú *Edit* por defecto con ⌘C/⌘V, pero no se ha probado.
- Los logos del CDN (`crossOrigin`), y el rendimiento del canvas con el mapa de liquidez y las burbujas, comparado con Chrome.
- Con IB conectado: que el apagado desconecte en menos de 5 s, también con una foto en curso.

## Fuera de alcance

- Windows y Linux. pywebview y PyInstaller los soportan, pero `flock`, las rutas de `~/Library` y el icono son de macOS.
- Notarización, Developer ID y autoactualización.
- Arrancar TWS o IB Gateway desde la app.
- Migrar automáticamente la base de datos de `backend/data/` a la de la app.
- Un menú propio (*Reload*, *Show log*) o un icono en la barra de menús.
- `Cache-Control` para `index.html`. Los assets de Vite llevan hash en el nombre, pero WKWebView podría servir un `index.html` antiguo de su caché después de reconstruir la app.
- Rotación del log.

## Notas

- Para usar las grabaciones existentes: `cp backend/data/gex.sqlite ~/Library/Application\ Support/TradeKit/data/`, con la app cerrada. También se puede poner `GEX_DB_PATH=/ruta/al/repo/backend/data/gex.sqlite` en el `.env` de la app, pero así los dos backends graban en el mismo archivo.
- `git tag --sort=-v:refname` lista las versiones, de la más nueva a la más vieja. Para volver a una: `git checkout v0.3 && ./build-app.sh` (eso crea otra versión nueva, con el código de la 0.3).
- Después de la mudanza, `~/Library/Caches/local.trade-gamma` es la caché de antes del nombre: se puede borrar. Cuando la app ya no encuentre ninguna carpeta de trade-gamma, `RENAMED` y `move_old_folders` se pueden quitar.
- Ejecutar sin empaquetar: `cd frontend && npm run build`, y después `cd backend && uv run --group desktop desktop.py`.
- Si el prototipo se queda: actualizar `docs/SPEC.md` (§5 y la puesta en marcha), y quizá registrar la elección de pywebview frente a Tauri y Electron en un ADR.
