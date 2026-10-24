export interface Vehiculo {
  matricula: string;
  lat: number;
  lon: number;
}

// Montevideo, como centro de referencia para dispersar los vehiculos simulados
const ORIGEN = { lat: -34.9011, lon: -56.1645 };
const METROS_POR_GRADO = 111_320;
const PASO_MAXIMO_METROS = 300;

// Primera letra de la matricula: el departamento (A Canelones ... S Montevideo)
const DEPARTAMENTOS = "ABCDEFGHIJKLMNOPQRS";
const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// Con una lista de matriculas, se simula exactamente esas; con un numero, se
// generan esa cantidad de matriculas al azar
export function crearVehiculos(cantidadOMatriculas: number | string[]): Vehiculo[] {
  const matriculas = Array.isArray(cantidadOMatriculas)
    ? cantidadOMatriculas
    : matriculasAleatorias(cantidadOMatriculas);
  return matriculas.map((matricula) => ({
    matricula,
    lat: ORIGEN.lat + (Math.random() - 0.5) * 0.5,
    lon: ORIGEN.lon + (Math.random() - 0.5) * 0.5,
  }));
}

function matriculasAleatorias(cantidad: number): string[] {
  const matriculas = new Set<string>();
  while (matriculas.size < cantidad) {
    matriculas.add(matriculaAleatoria());
  }
  return [...matriculas];
}

// Formato uruguayo sin espacio, ej. SBA1234
function matriculaAleatoria(): string {
  const numero = String(Math.floor(Math.random() * 10_000)).padStart(4, "0");
  return aleatorio(DEPARTAMENTOS) + aleatorio(LETRAS) + aleatorio(LETRAS) + numero;
}

function aleatorio(caracteres: string): string {
  return caracteres[Math.floor(Math.random() * caracteres.length)];
}

// No sigue una ruta real: alcanza con un paso aleatorio para ejercitar el pipeline
export function avanzar(vehiculo: Vehiculo): void {
  const pasoGrados = PASO_MAXIMO_METROS / METROS_POR_GRADO;
  vehiculo.lat += (Math.random() - 0.5) * pasoGrados;
  vehiculo.lon += (Math.random() - 0.5) * pasoGrados;
}
