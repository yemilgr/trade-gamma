# 01 · Modelo de líneas y backend para órdenes de acciones

Status: ready-for-agent
Spec: [../spec.md](../spec.md)

Hacer que `orderLines` seleccione órdenes STK por símbolo (tick 0.01, rango y roles como en opciones, etiqueta y pregunta LIVE sin contrato), con vitest. Comprobar con tests que `PUT /api/orders/{id}/price` acepta una orden STK en tick 0.01 y rechaza el lado equivocado.
