import { Vehiculo } from "./vehiculo";

export interface EventoTracking {
  matricula: string;
  timestamp: string;
  geom: { type: "Point"; coordinates: [number, number] };
}

export function construirEvento(
  vehiculo: Vehiculo,
  timestamp: Date = new Date(),
): EventoTracking {
  return {
    matricula: vehiculo.matricula,
    timestamp: timestamp.toISOString(),
    geom: { type: "Point", coordinates: [vehiculo.lon, vehiculo.lat] },
  };
}
