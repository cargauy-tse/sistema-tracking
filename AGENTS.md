# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Nodo periférico simulado de tracking para carga.uy (laboratorio TSE, Grupo 06): productor Kafka + una API HTTP de control (encender/apagar/estado) que usa el núcleo desde la página de nodos periféricos del backoffice. Los eventos siguen yendo solo por Kafka; la API es un canal de control aparte. Ver `../CLAUDE.md` para el contrato completo con Kafka/el núcleo.

Stack: Node.js, TypeScript, kafkajs, Express 5. Sin tests automatizados.

## Estructura

- `src/config.ts`: carga `.env` (conexión/credenciales de Kafka, obligatorias) y `tracking.config.json` (comportamiento de la simulación, opcional). Convierte los tiempos del JSON (en segundos) a milisegundos antes de exponerlos en `config`; el resto del código nunca ve segundos.
- `src/vehiculo.ts`: genera vehículos (matrícula + posición inicial) a partir de una cantidad (matrículas al azar, formato uruguayo) o de una lista fija de matrículas.
- `src/evento.ts`: arma el payload JSON del evento de tracking (`EventoTracking`), con `proveedor` = nombre del nodo. `construirEvento(vehiculo, proveedor, timestamp?)`: el timestamp explícito lo usa el backlog del parón para mandar eventos retroactivos.
- `src/simulador.ts`: clase `Simulador` con `encender()`, `apagar()` (idempotentes) y `resumen()`. Los vehículos se crean una sola vez en el constructor y se conservan entre apagados. Apagar limpia todos los temporizadores (también el del parón) y descarta lo acumulado: apagado no es un parón.
  - Cada vehículo reporta por su cuenta: primer reporte en un momento al azar dentro de `intervaloSegundos`, los siguientes cada `intervaloSegundos` ± `variacionReporte`.
  - Si `paron.habilitado`, cada `paron.frecuenciaSegundos` de funcionamiento normal todos los vehículos dejan de reportar por `paron.duracionSegundos`; durante la pausa no se descartan los reportes, se acumulan (`EstadoVehiculo.pendientes`). Al reanudar, cada vehículo manda de golpe lo acumulado con timestamps retroactivos (uno por intervalo salteado), simulando el pico de ~300 eventos/s de vehículos que recuperan cobertura.
- `src/kafka.ts`: cliente kafkajs (listener `EXTERNAL`, SASL_SSL + SCRAM-SHA-512, certificado autofirmado `kafka-ca.pem`).
- `src/api.ts`: API de control (`GET /health` abierto; `GET /estado`, `POST /encender`, `POST /apagar` con header `x-admin-token` = `NODO_TOKEN`, comparado en tiempo constante).
- `src/log.ts` / `src/traza.ts`: logs JSON con pino; cada log lleva `traceId`/`spanId` de la operacion en curso (`AsyncLocalStorage`). Los pedidos a la API continuan el `traceparent` del nucleo; cada evento abre su propia traza (`conTraza`) y la manda en el header `traceparent` del mensaje. Los timers se programan con `sinTraza` para no quedar atados al pedido que encendio el nodo. No uses `console.*`.
- `src/demo/recorrido.ts`: los puntos del recorrido de demo (Montevideo a Colonia con desvio por Nueva Helvecia). `POST /demo/recorrido` los reproduce para una matricula con `Simulador.reproducirRecorrido` (posiciones fijas, sin `avanzar`); `scripts/gpx-demo.ts` (`npm run demo:gpx`) genera `demo/recorrido-demo.gpx` con los mismos puntos para el emulador. Si se cambian los puntos, regenerar el GPX.
- `src/index.ts`: entrypoint — conecta a Kafka, crea el simulador (lo enciende si `ESTADO_INICIAL=encendido`), levanta la API, maneja `SIGINT`/`SIGTERM`.

## Build y run

```
npm install
cp .env.example .env   # KAFKA_PASSWORD real; sacar kafka-ca.pem del backend
cp tracking.config.example.json tracking.config.json   # opcional, ver abajo
npm run dev             # tsx watch
npm run build && npm start
```

- `.env` es para conexión/credenciales de Kafka (`KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD`, `KAFKA_CA_CERT_PATH`, `KAFKA_TOPIC`) y la identidad/API del nodo (`PORT`, `NODO_TOKEN`, `TRACKING_PROVEEDOR`, `ESTADO_INICIAL`). No le agregues comportamiento de la simulación.
- Para correr dos nodos a la vez en el host: dos `.env` distintos (otro `PORT`, otro `TRACKING_PROVEEDOR`, otra lista de `matriculas` vía `TRACKING_CONFIG_PATH`), mismo usuario de Kafka.
- `tracking.config.json` (gitignored, igual que `.env`; ruta configurable con `TRACKING_CONFIG_PATH`) es todo lo demás: `cantidadVehiculos`, `matriculas` (si tiene elementos, manda sobre `cantidadVehiculos` y simula exactamente esas), `intervaloSegundos` (la variable de entorno `TRACKING_INTERVALO_SEGUNDOS` manda sobre él), `variacionReporte` (0–1), `paron` (`habilitado`/`duracionSegundos`/`frecuenciaSegundos`). Si el archivo no existe, se usan los defaults de `tracking.config.example.json`. Detalle de cada campo en el README.
- Para que el núcleo genere infracciones reales sobre estos eventos (CU 3.4.5, ver `cargauy-backend/AGENTS.md`) las matrículas de `matriculas` tienen que coincidir con `Vehiculo`s ya cargados en el seed de Postgres del backend; si no, terminan en `matriculas_no_identificadas`.

## Tests

No hay suite automatizada. Para probar un cambio de lógica (p. ej. el parón) sin pegarle a Kafka real: instanciar `Simulador` desde un script ad-hoc con un `Producer` falso (`{ send: async ({ messages }) => { ...; return [{ partition: 0, baseOffset: "0" }]; } }`) y mockear `process.env` antes de importar `./config` (los imports de ES modules se evalúan antes que cualquier otro código del archivo, así que si necesitás setear env vars antes de que `config.ts` las lea, hacelo con `await import(...)` dinámico, no con un `import` estático arriba del archivo).

## Gotchas

- **Docker contenedor-contra-contenedor en local no es representativo**: `KAFKA_ADVERTISED_LISTENERS` del backend solo admite una dirección por listener. Si corrés este nodo en su propio contenedor contra el backend local, la conexión inicial a `host.docker.internal:29092` funciona, pero el broker después advierte `localhost:29092` para el resto de la conversación, que no resuelve desde otro contenedor → `ECONNREFUSED` al mandar mensajes. Para probar contra el backend local, correr `npm run dev` directo en el host (`KAFKA_BROKERS=localhost:29092`).
- **`TimeoutNegativeWarning` de kafkajs al conectar** (`RequestQueue.scheduleCheckPendingRequests`): es un bug/quirk interno de la librería, no de este código — confirmado con `NODE_OPTIONS=--trace-warnings`, el stack entero queda dentro de `node_modules/kafkajs`. No afecta el envío de eventos, se puede ignorar.
- Si `kafka-ca.pem` no existe en el host al correr `docker run -v "$(pwd)/kafka-ca.pem:/app/kafka-ca.pem:ro" ...`, Docker crea ahí una **carpeta vacía** en lugar de fallar, y después `readFileSync` tira `EISDIR: illegal operation on a directory, read`. Si pasa: borrar esa carpeta y sacar el certificado real con `docker compose cp kafka:/etc/kafka/secrets/kafka-ca.pem .` desde `cargauy-backend`.

## Conventions

- Código y comentarios en español, sin tildes en los comentarios (mismo criterio que `cargauy-backend`).
- Nombres de función/variable en español, camelCase.
- `dist/`, `node_modules/`, `.env`, `tracking.config.json`, `*.pem` y `package-lock.json` están gitignored — no son contenido a versionar.
