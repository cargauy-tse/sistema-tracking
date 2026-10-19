# Sistema de Tracking (carga.uy)

Nodo periférico simulado: productor de eventos de posición de los vehículos en viaje.

Stack: Node.js, TypeScript, kafkajs.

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
docker run --rm --env-file .env \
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
- `intervaloSegundos`: cada cuánto reporta un vehículo.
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
