# 03 — Recordar el intervalo

Status: resolved
Blocked by: 01

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md) (**intervalo**). Spec: [11 — Intervalo por teclado](../spec.md): "Frontend" (el intervalo guardado, `App`).

## Qué construir

Que al recargar, la página abra con el último intervalo elegido en este navegador, no siempre en 5m. Es uno por navegador, no uno por ticker, igual que las capas.

- **Modelo del intervalo:** `loadInterval()` y `saveInterval(interval)` en `localStorage`, bajo una clave del proyecto. Cada lectura y escritura va en `try/catch`. Una lectura que falla, que está vacía o que no es uno de los intervalos da 5m.
- **`App`:** el intervalo inicial es el guardado. Cada intervalo elegido se guarda, tanto desde el desplegable como desde el cuadro de teclado si ya existe.

## Criterios de aceptación

- [x] Test en vitest de `loadInterval`: nada guardado, algo ilegible, un intervalo desconocido y `localStorage` que lanza dan 5m; uno guardado vuelve tal cual.
- [x] Comprobado en el navegador:
  - elegir 30m y recargar abre en 30m;
  - en una ventana privada, o con el almacenamiento bloqueado, abre en 5m sin errores.
- [x] Documentación actualizada: `docs/SPEC.md` §8.1 (el intervalo se recuerda) y la entrada de `App.tsx` en `CLAUDE.md`.

## Comments

Implementado en la rama `spec-11-intervalo-por-teclado` (2026-10-29).
