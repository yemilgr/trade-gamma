# 04 — Niveles mayores y zero gamma

Status: ready-for-agent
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

- [ ] Niveles mayores por vencimiento, con los tests escritos primero. Incluyen el caso de un vencimiento sin netos positivos o sin negativos, en el que ese nivel no se muestra.
- [ ] Zero gamma, con los tests escritos primero:
  - el ejemplo de la referencia, 763 (−3) y 764 (+132), da 763,02;
  - se ignoran los strikes con neto 0;
  - con varios cruces gana el más cercano al spot;
  - sin ningún cruce da `null`.
- [ ] El DTE se cuenta en días naturales, con tests.
- [ ] El perfil de la API trae `majors` y `zero_gamma` de las dos métricas.
- [ ] Los estilos y colores de las líneas son los de §8.2, y la etiqueta lleva el DTE real.
- [ ] La leyenda y el botón **líneas** funcionan.
- [ ] Pasan `uv run pytest`, `npm run typecheck` y eslint.
