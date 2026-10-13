function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) {
    throw new Error(`Falta la variable de entorno ${nombre}`);
  }
  return valor;
}

export const config = {
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? "localhost:29092").split(","),
  kafkaUsername: requerida("KAFKA_USERNAME"),
  kafkaPassword: requerida("KAFKA_PASSWORD"),
  kafkaCaCertPath: process.env.KAFKA_CA_CERT_PATH ?? "./kafka-ca.pem",
  kafkaTopic: process.env.KAFKA_TOPIC ?? "tracking-eventos",
  cantidadVehiculos: Number(process.env.CANTIDAD_VEHICULOS ?? 10),
  intervaloMs: Number(process.env.INTERVALO_MS ?? 30000),
};
