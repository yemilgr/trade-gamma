# 03 — Botón liquidez y ⌥B

Status: ready-for-agent
Blocked by: 02

Vocabulario: [GLOSSARY.md](../../../GLOSSARY.md). Spec: [09 — Mapa de liquidez y burbujas](../spec.md), "Frontend" (controles). Relacionado: `docs/SPEC.md` §8.1 (barra superior) y §8.6 (atajos).

## Qué construir

Encender y apagar las burbujas con el ratón y con el teclado. El botón ya nace con la lógica de las dos capas, para que el ticket 07 solo tenga que añadir el mapa.

- **Botón liquidez** en la barra superior, junto a **líneas**, con el mismo estilo.
  - Está activo si alguna capa de liquidez está encendida.
  - Un clic apaga todas si alguna está encendida, y si no, las enciende todas.
  - Por ahora la única capa son las burbujas.
  - Tiene que caber en la barra estrecha (funcionalidad 05).
- **Atajo ⌥B** (Alt+B fuera de Mac): enciende y apaga las burbujas.
  - Nuevo en `SHORTCUTS`, con su `hint`, sus `keys` y su descripción.
  - Va por `event.code`, como ⌥R, porque en Mac ⌥B escribe `∫`.
  - No hace nada con el lanzador o la ayuda abiertos.
  - Sale en la ayuda (⌘/).
- **Recordado:** el estado de cada capa se guarda en `localStorage`, con `try/catch` como los recientes. Si no se puede leer, todas encendidas.
- Con las burbujas apagadas no se dibujan ni dan tooltip, pero los grupos siguen llegando y guardándose, así que al encenderlas están todas.

## Criterios de aceptación

- [ ] El botón **liquidez** y ⌥B encienden y apagan las burbujas, y el botón se ve activo cuando lo están.
- [ ] Al recargar, las burbujas siguen como se dejaron; en una ventana privada que no deja guardar, empiezan encendidas y nada falla.
- [ ] ⌥B no hace nada con un diálogo abierto, y sale en la ayuda de atajos.
- [ ] `shortcut.test.ts`: ⌥B por `event.code`, en Mac y en el resto, también cuando la tecla escribe `∫`.
- [ ] Comprobado en el navegador:
  - el botón y el atajo;
  - la barra superior a unos 400 px de ancho.
- [ ] Documentación actualizada:
  - `docs/SPEC.md` §8.1 (el botón) y §8.6 (el atajo);
  - `CLAUDE.md` (la entrada de `shortcut.ts`).
- [ ] Pasan `npm run typecheck`, `npm run lint` y `npm test`.
