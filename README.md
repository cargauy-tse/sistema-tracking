# Sistema de Tracking (carga.uy)

Nodo periférico simulado: productor de eventos de posición de los vehículos en viaje.

Stack: Node.js, TypeScript, kafkajs.

## Instalar y correr

```
npm install
cp .env.example .env   # completar KAFKA_PASSWORD con el valor real
npm run dev             # desarrollo (recarga automatica)
npm run build && npm start   # produccion
```

El certificado `kafka-ca.pem` se saca del compose de `cargauy-backend`:
`docker compose cp kafka:/etc/kafka/secrets/kafka-ca.pem .`

### Docker

```
docker build -t sistema-tracking .
docker run --rm --env-file .env -v "$(pwd)/kafka-ca.pem:/app/kafka-ca.pem:ro" sistema-tracking
```

## Simulación

- `CANTIDAD_VEHICULOS` vehículos con matrículas al azar en formato uruguayo (`SBA1234`).
  Cambian en cada arranque.
- Cada vehículo reporta por su cuenta: el primer reporte sale en un momento al azar dentro
  de `INTERVALO_MS` y los siguientes cada `INTERVALO_MS` ± 10 %, así los eventos se reparten
  en el tiempo en vez de salir todos juntos.
- Las posiciones son un paso aleatorio alrededor de Montevideo; todavía no siguen una ruta.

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
- Conexión por el listener `EXTERNAL` del broker: `SASL_SSL` + `SCRAM-SHA-512`, usuario
  `KAFKA_TRACKING_USER` (solo tiene permiso de escritura/`Describe` sobre
  `tracking-eventos`). Hay que confiar en el certificado autofirmado `kafka-ca.pem`

## Formato del mensaje (value)

JSON, UTF-8:

```json
{
  "matricula": "SBA1234",
  "timestamp": "2026-10-12T14:32:10.000Z",
  "geom": { "type": "Point", "coordinates": [-56.1645, -34.9011] }
}
```

- `matricula`: string.
- `timestamp`: ISO-8601 en UTC (sufijo `Z`). Momento en el que se capturó la posición
- `geom`: GeoJSON Point, WGS84 (SRID 4326). **`coordinates` es `[longitud, latitud]`**

## Comportamiento ante saturación

Pendiente de definir
