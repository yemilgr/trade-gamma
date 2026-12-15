# 02: TICK y TRIN por minuto en el backend

**Qué construir:** `internals.py` con los ocho contratos de los internos (resueltos por `Contracts`, sin ser tickers cargables) y, de momento, TICK y TRIN de los dos mercados: el histórico de 1 minuto de la sesión (`reqHistoricalData` por `answers.answered`, una vez por sesión y contrato, cacheado) y el valor en vivo (`last`) por `Level1Lines`. `GET /api/internals?session=` da los minutos de la sesión, por mercado, con `tick` y `trin` (y `null` en los demás campos), solo de la sesión regular. El `/ws` gana el mensaje `internals` con el minuto en curso, como mucho una vez por segundo, y el minuto que se cierra; un cliente lo pide al encender el MIS y lo suelta al apagarlo, y las líneas de nivel 1 se abren con el primer cliente y se cierran con el último.

**Bloqueado por:** —

**Status:** ready-for-agent

- [ ] Los minutos del histórico y los del vivo tienen la misma forma; el minuto en curso sustituye al último.
- [ ] Nada fuera de 9:30–16:00 ET.
- [ ] Una petición sin respuesta termina por `answers.answered`; 10168 / 354 / 162 dan el `notice` de la respuesta, no una excepción.
- [ ] Pruebas con el `IB` falso: histórico por minuto, vivo, apertura y cierre de líneas por clientes, el límite de 1 mensaje por segundo, los avisos.
