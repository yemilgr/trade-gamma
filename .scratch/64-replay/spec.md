# 64. Replay de sesión

Estado: implementado.

Reproducir una sesión grabada (velas, GEX, burbujas y libro) para practicar. Solo reproducción: sin órdenes simuladas. UI en inglés (ADR 0001). Ver `docs/adr/0025-replay-is-played-in-the-page.md`.

## Comportamiento

- Se entra con el botón **Replay**, junto al selector de sesión (⌥⇧P / Alt+Shift+P). Reproduce la sesión que muestra el gráfico activo (hoy incluida) y arranca en pausa a las 9:30 ET, a 15× (los primeros datos de una sesión llegan unos 40 s después de la apertura).
- **Todos los gráficos** comparten sesión y reloj. El selector de sesión cambia la sesión reproducida; el desplegable de perfil queda deshabilitado.
- Barra sobre los gráficos, marcada **REPLAY**: −1m, play/pausa, +1m, velocidad 1× 5× 15× 60× 300×, deslizador, hora ET y **Exit replay**. Espacio es play/pausa y ⇧← / ⇧→ saltan un minuto.
- A la hora T cada gráfico muestra solo lo que se sabía:
  - velas: la historia anterior, el premarket del día y las velas de la sesión hechas con las de 1m cerradas, a cualquier intervalo; el minuto en curso, de las operaciones en bolsa grabadas, o del punto medio del libro;
  - el spot es el cierre de la última vela;
  - GEX: la última foto grabada hasta T;
  - burbujas, mapa de liquidez y muros: solo lo grabado hasta T;
  - los indicadores salen de esas velas.
- Nada ordena desde un replay: los atajos de abrir, proteger, BE stop, cerrar y el bracket se rechazan con `Not while replaying`; no hay líneas de orden, de entrada ni marcas de ejecución. El cajón de la cuenta sigue siendo la cuenta real.
- Alertas y companion en pausa.
- Un gráfico de contrato queda vacío con `no replay for option charts`.
- No se recuerda: recargar vuelve a vivo.

## Límites

- Solo hay GEX, burbujas y libro de lo que se grabó; con solo velas, funciona sin ellos.
- El máximo y mínimo del minuto en curso son aproximados (operaciones agrupadas por segundo, a su precio medio).
- Reproduciendo hoy en horario de mercado, la liquidez llega hasta lo grabado al entrar.
