# 04 — Niveles mayores y zero gamma

Status: resolved
Blocked by: 03

Spec: [docs/SPEC.md](../../../docs/SPEC.md), §7.5 (niveles mayores, zero gamma, DTE), §8.1 (leyenda) y §8.2 (líneas, píldoras, botón líneas). Vocabulario: SPEC §2.

## Qué construir

Sobre el gráfico aparecen los niveles del perfil:

- **Niveles mayores del 1.er vencimiento** (el positivo y el negativo), en líneas discontinuas.
- **Niveles mayores del 2.º vencimiento**, en líneas punteadas.
- **Etiquetas** con el DTE real de cada vencimiento: `VOL+ 0DTE 765`, `VOL− 1DTE 760`, o `VOL+ 3DTE 260` en una acción un martes.
- **Zero gamma:** línea blanca punteada con la etiqueta `ZG VOL · 763.04`.
- **Píldoras** con las mismas etiquetas en el borde izquierdo, como en la referencia, y una etiqueta por cada nivel visible en la leyenda.

El botón **líneas** oculta y vuelve a mostrar los niveles y la zero gamma; el SPOT siempre se ve. Al cambiar entre VOL y OI cambian las etiquetas, los niveles y la zero gamma.

## Criterios de aceptación

- [x] Niveles mayores por vencimiento, con los tests escritos primero. Incluyen el caso de un vencimiento sin netos positivos o sin negativos, en el que ese nivel no se muestra.
- [x] Zero gamma, con los tests escritos primero:
  - el ejemplo de la referencia, 763 (−3) y 764 (+132), da 763,02;
  - se ignoran los strikes con neto 0;
  - con varios cruces gana el más cercano al spot;
  - sin ningún cruce da `null`.
- [x] El DTE se cuenta en días naturales, con tests.
- [x] El perfil de la API trae `majors` y `zero_gamma` de las dos métricas.
- [x] Los estilos y colores de las líneas son los de §8.2, y la etiqueta lleva el DTE real.
- [x] La leyenda y el botón **líneas** funcionan.
- [x] Pasan `uv run pytest`, `npm run typecheck` y eslint.

## Comments

- 2026-10-23 (implementer): Hecho. `gex.profile` trae los `majors` y la `zero_gamma` de las dos métricas. El gráfico dibuja los niveles como líneas de precio, con píldoras a la izquierda y una leyenda, y el botón **líneas** los oculta.
  - **Tests escritos primero:** los niveles mayores (con un vencimiento sin negativos, otro sin positivos y uno sin contratos) y la zero gamma: el ejemplo de la referencia (763,02), los netos a 0 ignorados y el cruce más cercano al spot. Dos tests pasaron sin cambiar código, porque el comportamiento ya existía: "sin cruce da `null`" y el DTE en días naturales, que se calcula así desde el ticket 03. Este último usa un viernes con vencimiento el lunes, que da 3 y no 1.
  - **Comprobado en el navegador** con un perfil sintético con la forma de la referencia, calculado por el propio `gex.profile`:
    - VOL da `VOL+ 0DTE 765`, `VOL− 0DTE 762`, `VOL+ 3DTE 770`, `VOL− 3DTE 760` y `ZG VOL · 763.02`;
    - con OI cambian las etiquetas, los niveles y la zero gamma, sin pedir nada;
    - **líneas** oculta los niveles, la zero gamma, las píldoras y la leyenda, y el SPOT sigue;
    - las líneas y las píldoras siguen el zoom.
  - **Con datos reales no se pudo ver:** a las 03:44 ET del viernes, el 0DTE de ese día aún no tenía datos al cierre. El perfil salió con una sola barra a 0 y sin niveles. Es el ticket 10: el 1.er vencimiento debería cambiar en la apertura.

  Decisiones tomadas al implementar:
  - `majors` lleva siempre una entrada por vencimiento, en orden. Un nivel que no existe va como `null`, y la UI no lo dibuja. Así el frontend sabe por la posición cuál es del 1.º (discontinua) y cuál del 2.º (punteada). SPEC §7.8 actualizada.
  - Cada línea lleva su etiqueta en el eje, como pide §8.2: el título (`VOL+ 0DTE`, `ZG VOL ·`) junto al precio, igual que el SPOT. Las píldoras de la izquierda y la leyenda son solo de los niveles mayores, como en la referencia. **Por confirmar:**
    - La referencia no muestra etiqueta en el eje para los mayores. Quitarla es poner `axisLabelVisible` a `false` en los mayores.
    - La zero gamma no tiene píldora ni entrada en la leyenda.
  - Las discontinuas usan `LineStyle.LargeDashed`. A 1 px, `Dashed` (2 px y 2 de hueco) no se distingue de `Dotted`.
  - Si dos píldoras se solaparían, se dibujan una al lado de la otra. Pasa cuando los dos vencimientos tienen el nivel mayor en el mismo strike, cosa frecuente en strikes redondos.

  Decisiones de la revisión de código:
  - **Corregido:**
    - Se quitó el `autoscaleInfo` de las píldoras. Las barras ya llevan la escala a todos los strikes, y con él la escala saltaba al pulsar **líneas**.
    - Un solo mapa de colores por tono (`TONE_COLORS`) para las líneas y la leyenda.
    - Nombres: `_metric_profile` en `gex`, y `onLevelsShown(shown)` como `onMetric(metric)`.
    - El comentario del `useMemo` da la razón real: no rehacer las líneas en cada spot.
    - `.toggle` comparte el CSS de los campos.
    - Test del caso sin positivos.
    - El ejemplo JSON de §7.8.
  - **No se cambia:**
    - Las dos primitivas comparten algo de código repetido; dos copias no justifican una clase base.
    - `Majors` es una pareja de niveles, así que el plural vale.
