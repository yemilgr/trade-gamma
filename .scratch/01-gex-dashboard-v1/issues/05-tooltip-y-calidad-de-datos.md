# 05 — Tooltip y calidad de datos

Status: resolved
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.3 (paso 4), §7.5 (Black-Scholes), §7.8 (`strikes`, `discarded`) y §8.2 (tooltip y avisos). Vocabulario: SPEC §2.

## Qué construir

- **Tooltip.** Al pasar el ratón por una barra aparece un tooltip con:
  - el strike;
  - el GEX neto, el de calls y el de puts, en $M;
  - el volumen y el OI de la call y de la put;
  - la IV de la call y de la put.
- **Gamma con Black-Scholes.** Los contratos sin gamma de IB pero con IV entran en el perfil con la gamma calculada por Black-Scholes.
- **Descartados.** Los contratos que no tienen ni gamma ni IV se descartan, y la UI muestra "descartados: N".

## Criterios de aceptación

- [x] La IV sale de `modelGreeks.impliedVol`; si no hay, de la media de `bidGreeks` y `askGreeks`.
- [x] Black-Scholes, con los tests escritos primero:
  - coincide con un valor conocido;
  - T tiene un mínimo de 1 minuto;
  - el vencimiento es a las 16:00 ET en las series PM y a las 09:30 ET en las AM.
- [x] Cada contrato lleva `gamma_source` (`ib` o `bs`).
- [x] El perfil incluye `strikes` (volumen, OI e IV de la call y de la put) y `discarded`.
- [x] El tooltip muestra los importes en $M.
- [x] El aviso de descartados solo aparece si N > 0.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho.
  - **Backend.** Cada contrato lleva su `iv` y su `gamma_source`. Un contrato con IV pero sin gamma de IB recibe la de `gex.black_scholes_gamma`, y uno sin ninguna de las dos se descarta. El perfil trae `strikes` (volumen, OI e IV de la call y de la put de cada strike del 1.er vencimiento) y `discarded`.
  - **Frontend.** Al pasar el ratón por una barra sale el tooltip: el strike, el GEX neto, de calls y de puts en $M, y el volumen, el OI y la IV de cada lado. La barra superior dice "descartados: N" si N > 0.
  - **Tests escritos primero**, en las costuras acordadas con el usuario:
    - Black-Scholes (`gex.black_scholes_gamma`): el valor conocido (ATM, 20%, un año: 0,0198476), el mínimo de 1 minuto en T y el vencimiento a las 16:00 ET (PM) o a las 09:30 ET (AM).
    - `Chain.snapshot` contra el IB falso: la IV del modelo, la media de bid y ask, la gamma de Black-Scholes con `gamma_source` `bs`, y que no se lean los greeks de bid y ask de una línea anterior.
    - `gex.profile`: `strikes` y `discarded`.
    - La aserción del test de la API pasó sin cambiar código, porque solo comprueba que `gex.profile` llega al JSON.
  - **Comprobado en el navegador** (Playwright) con un perfil sintético calculado por el propio `gex.profile`:
    - el tooltip sale en las barras positivas (a la derecha del eje) y en las negativas (a la izquierda), y desaparece fuera de ellas;
    - se coloca hacia el centro del gráfico, para no salirse;
    - un lado descartado muestra la IV como "—";
    - el aviso dice "descartados: 10".
  - **Con datos reales no se pudo ver:** a las 04:21 ET, IB no dio el precio de SPY. Respondió con "Error 10089 … requires additional subscription for API … ARCA/TOP/ALL", así que el perfil respondió 503. Ver ticket 10.

  Decisiones tomadas al implementar:
  - **Series AM (con el usuario).** `black_scholes_gamma` acepta `am` y está probada con las dos horas, pero la cadena trata todas las series como PM. Hoy solo se resuelven acciones y ETFs, y todas son PM. El ticket 06 conectará las AM cuando sepa cómo las marca IB (§11.3).
  - **IV de bid y ask.** Si IB calculó solo una de las dos, se usa esa. Una IV de 0 cuenta como que no hay: Black-Scholes no daría gamma con ella. SPEC §7.3 actualizada.
  - **`discarded`** cuenta los descartados de los dos vencimientos, porque los niveles mayores del 2.º también los pierden. **`strikes`** incluye el volumen y el OI de los contratos descartados, con la IV a `null`.
  - **Importes en $M.** Se muestran con 2 decimales. Por debajo de $10.000 llevan 2 cifras significativas (`-0.0018 $M`), para que en un ticker poco líquido no salga todo "0.00 $M".
  - **Zona del tooltip.** La zona activa es la barra tal como se dibujó, con 2 px de margen. Si los strikes están a menos de unos 13 px, las zonas de dos vecinos se solapan y gana el de abajo.

  Decisiones de la revisión de código:
  - **Corregido:**
    - `strikes` suma el volumen y el OI de las trading classes de cada strike, como las barras. Antes la última sobrescribía a las demás. Pasaría con 2SPY, y con el ticket 06 cada día antes de un mensual de SPX. La IV es la de la primera que la tiene.
    - Una IV de 0 ya no se guarda como 0 ("0.0%") ni entra en la media de bid y ask.
    - Los importes pequeños ya no se ven como 0.00 $M.
    - `ET` se define una sola vez, en `models.py`.
    - El momento de la foto se llama `ts` en toda la cadena.
    - El tooltip exporta su `Placement`, que usa el estado `Hover` de `GexChart`.
    - Nombres: la prop `sides` del tooltip y `entry` en `_strikes`, para no llamar `strike` a un dict.
  - **No se cambia:**
    - `_strikes` y `_bars` agrupan por strike con la misma forma, pero cada uno construye su propia entrada. Un helper común no ahorra casi nada.
    - Las claves `f"{side}_volume"` siguen el estilo de `bar["call" if … else "put"]`.

  **Para más adelante:** la primera vez que se cargó la página de prueba, las velas pasaron del eje central y la escala no cubría todos los strikes. Al recargar y en una pestaña nueva salió bien, y el tooltip no cambia la vista. No se pudo reproducir.
