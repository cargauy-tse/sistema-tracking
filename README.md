# Sistema de Tracking (carga.uy)

Nodo periférico simulado: productor de eventos de posición de los vehículos en viaje, con
una API HTTP de control para que el núcleo lo encienda, lo apague y consulte su estado.

Stack: Node.js, TypeScript, kafkajs, Express 5.

Puede haber varios nodos publicando a la vez en el mismo topic (cada uno con sus propios
vehículos). Todos usan el mismo usuario de Kafka; lo que los distingue es su nombre
(`TRACKING_PROVEEDOR`), que va en cada evento.

## Instalar y correr

```
npm install
cp .env.example .env   # completar KAFKA_PASSWORD con el valor real
cp tracking.config.example.json tracking.config.json   # opcional, ver "Simulación"
npm run dev             # desarrollo (recarga automatica)
npm run build && npm start   # produccion
```

El certificado `kafka-ca.pem` se saca del compose de `cargauy-backend`:
`docker compose cp kafka:/etc/kafka/secrets/kafka-ca.pem .`

### Docker

```
docker build -t sistema-tracking .
docker run --rm --env-file .env -p 3100:3100 \
  -v "$(pwd)/kafka-ca.pem:/app/kafka-ca.pem:ro" \
  -v "$(pwd)/tracking.config.json:/app/tracking.config.json:ro" \
  sistema-tracking
```

El montaje de `tracking.config.json` es opcional: si no está, se usan los valores por
defecto (ver abajo).

## Simulación

El comportamiento de la simulación se configura en `tracking.config.json` (no versionado,
se crea con `cp tracking.config.example.json tracking.config.json`; si no existe, se usan
los valores por defecto de ese ejemplo). La ruta se puede cambiar con la variable de
entorno `TRACKING_CONFIG_PATH`.

```json
{
  "cantidadVehiculos": 10,
  "intervaloSegundos": 30,
  "variacionReporte": 0.1,
  "matriculas": [],
  "paron": {
    "habilitado": false,
    "duracionSegundos": 60,
    "frecuenciaSegundos": 300
  }
}
```

- `cantidadVehiculos`: cuántos vehículos simular con matrículas al azar en formato
  uruguayo (`SBA1234`), que cambian en cada arranque. Se ignora si `matriculas` no está vacío.
- `matriculas`: lista fija de matrículas a simular (por ejemplo, para que coincidan con
  vehículos ya cargados en el núcleo). Si tiene elementos, manda sobre `cantidadVehiculos`.
- `intervaloSegundos`: cada cuánto reporta un vehículo. La variable de entorno
  `TRACKING_INTERVALO_SEGUNDOS` manda sobre este valor.
- `variacionReporte`: variación de cada reporte respecto a `intervaloSegundos` (± este
  porcentaje, entre 0 y 1), para que un vehículo no reporte siempre exactamente al mismo ritmo.
- `paron`: simula vehículos que pierden cobertura y la recuperan de golpe. Si
  `habilitado`, cada `frecuenciaSegundos` de funcionamiento normal todos los vehículos dejan
  de reportar durante `duracionSegundos`; al terminar, cada uno manda de una los eventos que
  se perdió (con timestamps retroactivos), reproduciendo el pico de ~300 eventos/s que
  menciona la letra (vehículos que recuperan cobertura y descargan lo acumulado).

Cada vehículo reporta por su cuenta: el primer reporte sale en un momento al azar dentro
de `intervaloSegundos` y los siguientes cada `intervaloSegundos` ± `variacionReporte`, así
los eventos se reparten en el tiempo en vez de salir todos juntos (salvo durante un paron).
Las posiciones son un paso aleatorio alrededor de Montevideo; todavía no siguen una ruta.

## Variables de entorno

| Variable | Default | Qué es |
|---|---|---|
| `KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD`, `KAFKA_CA_CERT_PATH`, `KAFKA_TOPIC` | ver `.env.example` | Conexión a Kafka |
| `PORT` | `3100` | Puerto de la API de control. No es 3000 para no chocar con el frontoffice en local; con más de un nodo, uno por puerto (3100, 3101, ...). En un PaaS lo suele fijar la plataforma |
| `NODO_TOKEN` | — | Token que exige la API (header `x-admin-token`). Obligatorio con `NODE_ENV=production` |
| `TRACKING_PROVEEDOR` | `KAFKA_USERNAME` | Nombre del nodo: va en cada evento y tiene que coincidir con el nombre con que se lo da de alta en el backoffice |
| `TRACKING_INTERVALO_SEGUNDOS` | `intervaloSegundos` del archivo | Cada cuánto reporta cada vehículo, en segundos (mayor a 0) |
| `ESTADO_INICIAL` | `encendido` | `encendido` o `apagado` (hasta que el núcleo lo encienda) |
| `LOG_LEVEL` | `info` | Nivel de los logs (`debug`, `info`, `warn`, `error`) |

## Logs

Los logs salen por stdout en JSON, una línea por log (pino). Cada evento enviado y cada
pedido a la API de control (salvo `/health`) llevan `traceId` y `spanId`: los pedidos
usan el `traceId` del header `traceparent` que manda el núcleo, y cada evento tiene el
suyo, que viaja en los headers del mensaje de Kafka. Para leerlos formateados en
desarrollo: `npm run dev:legible`.

## API de control

Es un canal de control aparte: los eventos siguen yendo solo por Kafka (one-way). Si
`NODO_TOKEN` está definido, todas las rutas salvo `/health` exigen el header
`x-admin-token`.

| Ruta | Qué hace |
|---|---|
| `GET /health` | `{ "estado": "ok" }`, sin autenticación (health check del PaaS) |
| `GET /estado` | Estado del nodo (ver abajo) |
| `POST /encender` | Empieza a reportar. Idempotente. Devuelve el estado |
| `POST /apagar` | Deja de reportar. Idempotente. Devuelve el estado |

```json
{
  "nombre": "tracking",
  "estado": "ENCENDIDO",
  "vehiculos": 10,
  "eventosEnviados": 1234,
  "ultimoEnvio": "2026-11-01T18:00:00.000Z",
  "ultimoError": null
}
```

| `POST /demo/recorrido` | Reproduce el recorrido de demo para una matrícula (ver "Recorrido de demo"). 202 |
| `DELETE /demo/recorrido/:matricula` | Corta el recorrido de esa matrícula. 204, o 404 si no estaba reproduciendo |

Apagado no es lo mismo que el paron: no se acumula nada, los vehículos simplemente no
reportan. Los vehículos (y sus matrículas) se conservan entre un apagado y el siguiente
encendido.

## Recorrido de demo

Viaje fijo del Puerto de Montevideo al Puerto de Colonia por Ruta 1, con un desvío que
deja la ruta por la Ruta 53, entra a Nueva Helvecia y vuelve por la Ruta 52 y Colonia
Valdense (hasta ~4 km fuera de la ruta). Son 59 puntos (`src/demo/recorrido.ts`): cada
~4 km sobre la ruta y cada ~700 m en el desvío, sacados del trazado de OpenStreetMap.

```
curl -X POST http://localhost:3100/demo/recorrido \
  -H "x-admin-token: $NODO_TOKEN" -H "Content-Type: application/json" \
  -d '{"matricula": "SCK7354", "duracionSegundos": 30}'
```

- Manda todos los puntos repartidos en `duracionSegundos` (1 a 30, por defecto 30), cada
  evento con el timestamp del envío. Responde enseguida con la cantidad de puntos.
- Exige el nodo encendido y una matrícula que el nodo no esté simulando (409 si no).
  Pedirlo otra vez para la misma matrícula reinicia el recorrido; apagar el nodo lo corta.
- El núcleo audita la ruta con las posiciones entre el inicio y el fin del viaje, y
  cualquier posición fuera de ese rango genera un `VIAJE_SIN_GUIA`: hay que pedirlo
  después de registrar el inicio y registrar el fin cuando termina.
- Para el emulador de Android: `demo/recorrido-demo.gpx` tiene los mismos puntos,
  repartidos en 30 s (`npm run demo:gpx -- <segundos>` lo regenera con otra duración). Se carga en
  Extended controls > Location > Routes y se reproduce a 1x junto con el pedido.

## Contrato con Kafka

- Topic `tracking-eventos` (3 particiones, retención de 3 días o 2 GiB por partición),
  creado por `kafka-init` en el `docker-compose.yml` de `cargauy-backend`.
- Un evento por vehículo en viaje cada 30 s. Volumen objetivo ~100 eventos/s (~3000
  vehículos reportando a la vez), con picos de hasta ~300 eventos/s.
- Entrega **at-least-once**: el núcleo puede recibir eventos duplicados o fuera de
  orden. La deduplicación y la reconstrucción de la ruta por `timestamp` las hace el
  consumidor (`ingesta-tracking`) — este nodo no tiene que garantizar exactly-once ni
  orden de entrega.
- **Clave de partición del mensaje Kafka = `matricula`** del vehículo.
- Header `traceparent` (W3C Trace Context): cada evento sale con su propio `traceId`, que
  la ingesta del núcleo usa en sus logs al procesarlo.
- Conexión por el listener `EXTERNAL` del broker: `SASL_SSL` + `SCRAM-SHA-512`, usuario
  `KAFKA_TRACKING_USER` (solo tiene permiso de escritura/`Describe` sobre
  `tracking-eventos`). Hay que confiar en el certificado autofirmado `kafka-ca.pem`

## Formato del mensaje (value)

JSON, UTF-8:

```json
{
  "matricula": "SBA1234",
  "timestamp": "2026-10-12T14:32:10.000Z",
  "geom": { "type": "Point", "coordinates": [-56.1645, -34.9011] },
  "proveedor": "tracking"
}
```

- `matricula`: string.
- `timestamp`: ISO-8601 en UTC (sufijo `Z`). Momento en el que se capturó la posición
- `geom`: GeoJSON Point, WGS84 (SRID 4326). **`coordinates` es `[longitud, latitud]`**
- `proveedor`: string, nombre del nodo que publicó el evento (`TRACKING_PROVEEDOR`). La
  ingesta lo guarda en Mongo; es opcional del lado del consumidor, para no romper con
  productores que todavía no lo mandan.

## Comportamiento ante saturación

Pendiente de definir
