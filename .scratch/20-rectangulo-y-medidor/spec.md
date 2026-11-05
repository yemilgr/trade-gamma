# 20 · Rectángulo y medidor

Dos herramientas más en la barra de dibujo (spec 15), modeladas en TradingView.

## Rectángulo (`rect`)
- Dos esquinas `{time, price}` (como la línea de tendencia), relleno translúcido (`--drawing-rect`) y borde de 1 px (`--drawing-line`).
- Se crea como la línea de tendencia: arrastrando, o con dos clics.
- Seleccionado: 8 tiradores (4 esquinas, 4 lados). Una esquina mueve sus dos bordes, un lado el suyo, el cuerpo todo. Los instantes se mueven por velas (como el resto), los precios por la diferencia. Arrastrar un borde más allá del opuesto da la vuelta al rectángulo; se guarda con la primera esquina arriba a la izquierda.
- Persistente: `Rectangle` en `api.py`, `kind: "rect"`, exactamente dos puntos. Sin texto ni color elegible.

## Medidor (`measure`)
- Efímero, no es un `Drawing`: no se guarda, no se sincroniza, no se selecciona ni se arrastra.
- Mismo gesto que la línea de tendencia. Al terminar queda en pantalla hasta que se empieza otro, o se pulsa Escape, o se cambia de herramienta o de ticker.
- Caja entre los dos puntos (verde si el segundo está más alto, roja si más bajo), flechas en cruz y una píldora con `+2.40 (0.32%)` (diferencia y % del primer punto) y `20 bars · 1h 40m`.
- Las velas se cuentan sobre el eje del gráfico (como los arrastres): un hueco entre sesiones no cuenta horas. El tiempo es velas × intervalo, en horas y minutos.
- Con el cursor, Shift + clic lo empieza también (como TradingView) sin cambiar de herramienta; el siguiente clic lo termina y el que sigue, o Escape, lo borra.
