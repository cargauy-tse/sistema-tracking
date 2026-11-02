import { Vehiculo } from "./vehiculo";

export interface EventoTracking {
  matricula: string;
  timestamp: string;
  geom: { type: "Point"; coordinates: [number, number] };
  // Nombre del nodo que publico el evento: todos los nodos comparten el
  // mismo usuario de Kafka, asi que es la unica forma de saber de quien es
  proveedor: string;
}

export function construirEvento(
  vehiculo: Vehiculo,
  proveedor: string,
  timestamp: Date = new Date(),
): EventoTracking {
  return {
    matricula: vehiculo.matricula,
    timestamp: timestamp.toISOString(),
    geom: { type: "Point", coordinates: [vehiculo.lon, vehiculo.lat] },
    proveedor,
  };
}
