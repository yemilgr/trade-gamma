# 44 — Barra de estilo de dibujos

Sustituye el menú de clic derecho de color (spec 41) por una barra flotante sobre el dibujo seleccionado (línea horizontal, línea de tendencia, rectángulo): color, grosor (1–4 px), estilo (continua, discontinua, punteada), duplicar, bloquear y borrar.

- Duplicar crea una copia desplazada, seleccionada y desbloqueada (sin portapapeles).
- Bloqueado: se puede seleccionar, pero no se arrastra, no muestra handles y no se borra (botón ni Delete) hasta desbloquearlo.
- Clic derecho sobre un dibujo solo lo selecciona.
- Se guarda en el backend (`width`, `style`, `locked`), sin migración.
- Fuera de alcance: copiar/pegar entre gráficos, mover la barra, posiciones larga/corta.

## Último estilo

El último color, grosor y estilo elegidos en la barra se recuerdan por tipo (línea horizontal, tendencia, rectángulo) y el siguiente dibujo de ese tipo empieza con él (también la vista previa). No se recuerda el bloqueo; los dibujos existentes y los duplicados no cambian. Se guarda en el estado guardado (`drawing-styles`).
