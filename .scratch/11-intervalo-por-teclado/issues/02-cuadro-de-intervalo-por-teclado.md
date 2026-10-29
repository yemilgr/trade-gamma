# 02 — Cuadro de intervalo por teclado

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**, **lanzador**). Spec: [11 — Intervalo por teclado](../spec.md): "Solución" y "Frontend" (modelo del intervalo, atajo, `App`, cuadro de intervalo, barra superior). Relacionado: `docs/SPEC.md` §8.6.

## Qué construir

Que al teclear un dígito en cualquier parte de la página se abra el cuadro **Intervalo** con ese dígito ya escrito. Mientras escribes, el cuadro dice qué intervalo entiende; Enter lo aplica y Esc o un clic fuera lo cierran sin cambiar nada. Las letras siguen abriendo el lanzador; los dígitos ya no.

- **Modelo del intervalo:**
  - `parseInterval(text)` devuelve un intervalo, `'unavailable'` o `null` (texto vacío). Un número solo son minutos; `m` y `h` marcan minutos y horas, sin distinguir mayúsculas y sin espacios; una unidad sola vale 1. Los ceros a la izquierda no cuentan. 60, 120, 180 y 240 son 1h, 2h, 3h y 4h. Todo lo demás es `'unavailable'`.
  - `intervalName(interval)`: "1 minuto", "10 minutos", "1 hora", "2 horas".
- **Atajos:**
  - `INTERVAL` (`0–9`, "Cambiar el intervalo") se queda con los dígitos: sin ⌘, Ctrl ni Alt, sin un IME componiendo, y por la tecla tecleada, así valen el teclado numérico y la fila superior.
  - `TYPED_TICKER` pasa a solo letras (`A–Z`).
  - La ayuda de atajos lista los dos.
- **`App`:** abre el cuadro en las mismas condiciones en que hoy una tecla abre el lanzador (fuera de un campo de texto, sin el lanzador ni la ayuda abiertos) y cierra la ayuda. Aplicar un intervalo hace lo mismo que el desplegable; aplicar el que ya se ve solo cierra el cuadro.
- **Cuadro:** un diálogo pequeño y centrado sobre el fondo de los diálogos.
  - Un campo con el foco y el cursor tras el dígito, y debajo lo que entiende: su nombre, "no disponible" o nada con el campo vacío.
  - Enter no hace nada con "no disponible" ni con el campo vacío.
  - Al cerrar, el foco vuelve a donde estaba.
  - Accesible: un diálogo modal, el campo etiquetado "Intervalo" y lo que entiende anunciado (`aria-live`).
- **Desplegable:** al pie, la pista "escribe un número · 0–9".

## Criterios de aceptación

- [x] Test en vitest de `parseInterval`: `5`, `5m`, `5M`, `05`, `1h`, `1H`, `h`, `m`, `60` → 1h, `240` → 4h, `90`, `7`, `0`, `8h`, `2x`, `''` y con espacios.
- [x] Test en vitest de `intervalName`: singular y plural, de minutos y de horas.
- [x] `shortcut.test.ts`:
  - `INTERVAL` acepta `0`–`9`, con Shift o sin él;
  - `INTERVAL` no acepta ⌘, Ctrl, Alt ni un IME componiendo;
  - `TYPED_TICKER` ya no acepta dígitos y sigue aceptando letras.
- [ ] Comprobado en el navegador:
  - [ ] `1`, `0`, Enter trae velas de 10m; `1`, `h`, Enter, de 1h; `6`, `0`, Enter, de 1h (comprobado solo que pide `interval=10m` e `interval=1h`: el backend en marcha era anterior al 01 y respondió 422; `1`, `5`, Enter sí trajo velas de 15m);
  - [x] `7` dice "no disponible" y Enter no hace nada;
  - [x] Esc y el clic fuera no cambian nada;
  - [x] un dígito en el lanzador se escribe en él;
  - [x] una letra sigue abriendo el lanzador;
  - [ ] el teclado numérico funciona (comprobado solo con un `keydown` sintético `key: '3'`, `code: 'Numpad3'`, como lo da Bloq Num; no con un teclado numérico de verdad);
  - [x] funciona en una sesión pasada.
- [x] Documentación actualizada:
  - `docs/SPEC.md` §8.6 (los atajos `0–9` y `A–Z`, el cuadro);
  - `CLAUDE.md`: las entradas de `shortcut.ts`, el módulo del intervalo, el cuadro y la lista de `npm test`.

## Comments

Implementado en la rama `spec-11-intervalo-por-teclado` (2026-10-29). Queda por comprobar a mano: 10m y 1h por teclado con velas de verdad (solo se vio la petición, el backend en marcha era anterior al ticket 01) y un teclado numérico real. El atajo se llama ahora `TYPED_INTERVAL` y `parseInterval` devuelve un resultado etiquetado (arreglos de la revisión, 7af60a4).
