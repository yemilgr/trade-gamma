# 50 · Cotizar las opciones expiración por expiración

Estado: descartado por el usuario (2026-12-15), sin construir.

Tras el [spec 49](../49-apertura-de-opciones-sin-repetir-trabajo/spec.md), con `OPT_ALLOW_0DTE` en true el plan de Buy Call / Buy Put abre las líneas de las dos primeras expiraciones a la vez (hasta 20) y las rankea juntas. Aquí, la opción de cotizarlas por etapas. UI en inglés (ADR 0001).

## Alcance

- **Decidir con medidas**: solo se hace si, con el mercado abierto, `quotes` del log del spec 48 sigue siendo lo más lento o se topa con el límite de líneas de IB. Si queda en cientos de ms, se descarta.
- **Escalonado opcional**: un ajuste `OPT_STAGE_EXPIRATIONS` (desactivado por defecto) cotiza primero la expiración más cercana; si alguno de sus contratos pasa los filtros, se rankea entre esos y se compra; si no, se cotiza la siguiente.
- **Fuera**: cambiar los filtros o el ranking; cambiar el valor por defecto de `OPT_ALLOW_0DTE`.

## Consecuencias a aceptar

- Deja de elegirse el mejor de las dos expiraciones: una 0DTE que califique gana aunque la siguiente puntuara mejor.
- El peor caso (la primera no califica) paga dos rondas de cotización seguidas.
