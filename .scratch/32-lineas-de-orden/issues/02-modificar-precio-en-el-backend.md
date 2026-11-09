# 02 · Modificar el precio de una orden viva (backend)

Status: ready-for-agent
Spec: [../spec.md](../spec.md) (seam 1) · ADR 0007

Endpoint que reenvía la misma orden con solo el precio cambiado: valida tick, lado del TP/SL, que la conexión pueda modificarla, y que tenga precio; 409 en inglés si no; guard de 30 s. Pruebas HTTP contra el IB falso; informar al frontend de qué órdenes son modificables si hace falta. Actualizar ARCHITECTURE.md.
