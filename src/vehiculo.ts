export interface Vehiculo {
  matricula: string;
  lat: number;
  lon: number;
}

// Montevideo, como centro de referencia para dispersar los vehiculos simulados
const ORIGEN = { lat: -34.9011, lon: -56.1645 };
const METROS_POR_GRADO = 111_320;
const PASO_MAXIMO_METROS = 300;

export function crearVehiculos(cantidad: number): Vehiculo[] {
  return Array.from({ length: cantidad }, (_, indice) => ({
    matricula: `TRK${String(indice + 1).padStart(4, "0")}`,
    lat: ORIGEN.lat + (Math.random() - 0.5) * 0.5,
    lon: ORIGEN.lon + (Math.random() - 0.5) * 0.5,
  }));
}

// No sigue una ruta real: alcanza con un paso aleatorio para ejercitar el pipeline
export function avanzar(vehiculo: Vehiculo): void {
  const pasoGrados = PASO_MAXIMO_METROS / METROS_POR_GRADO;
  vehiculo.lat += (Math.random() - 0.5) * pasoGrados;
  vehiculo.lon += (Math.random() - 0.5) * pasoGrados;
}
