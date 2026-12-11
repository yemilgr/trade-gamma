# 57. Sonido de las alertas y popups a medida

Estado: implementado.

Elegir cómo suena una **Alerta** ([spec 56](../56-alertas-sobre-niveles/spec.md)), y dónde y cómo de grandes salen los popups. Todo en **Settings > Notifications**, se aplica al guardar. UI en inglés (ADR 0001).

| Campo | Opciones (en negrita, la de partida) |
| --- | --- |
| Alert sound | **Beep**, Double beep, Chime, Bell, Ping, Alarm |
| Popup position | Top left, Top center, **Top right**, Bottom left, Bottom center, Bottom right |
| Popup size | Small, **Normal**, Large, Extra large, XXL, XXXL |

- **Preview**, junto a la lista de sonidos, toca el elegido aún sin guardar, también con el sonido apagado.
- Los sonidos se generan con Web Audio, sin ficheros. El interruptor **Sound** sigue en el menú **Alerts**.
- Posición y tamaño valen para todos los popups: alertas, fills y rechazos.
- Se guardan en las claves `alerts` (`tone`) y `toasts` (`size`) del estado guardado.
