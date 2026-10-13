import { Producer } from "kafkajs";
import { config } from "./config";
import { avanzar, crearVehiculos, Vehiculo } from "./vehiculo";
import { construirEvento } from "./evento";

export function iniciarSimulacion(productor: Producer): NodeJS.Timeout {
  const vehiculos: Vehiculo[] = crearVehiculos(config.cantidadVehiculos);
  console.log(`Simulando ${vehiculos.length} vehiculos en viaje`);

  return setInterval(() => {
    enviarEventos(productor, vehiculos).catch((err) =>
      console.error("Error enviando eventos a Kafka", err),
    );
  }, config.intervaloMs);
}

async function enviarEventos(
  productor: Producer,
  vehiculos: Vehiculo[],
): Promise<void> {
  const mensajes = vehiculos.map((vehiculo) => {
    avanzar(vehiculo);
    return {
      key: vehiculo.matricula,
      value: JSON.stringify(construirEvento(vehiculo)),
    };
  });

  await productor.send({ topic: config.kafkaTopic, messages: mensajes });
  console.log(`Enviados ${mensajes.length} eventos`);
}
