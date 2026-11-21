import { existsSync, readFileSync } from "fs";
import { log } from "./log";

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) {
    throw new Error(`Falta la variable de entorno ${nombre}`);
  }
  return valor;
}

interface ParonArchivo {
  habilitado: boolean;
  duracionSegundos: number;
  frecuenciaSegundos: number;
}

// Lo que se lee de tracking.config.json: tiempos en segundos, mas faciles de
// leer/editar a mano que en milisegundos
interface ConfiguracionSimulacionArchivo {
  cantidadVehiculos: number;
  intervaloSegundos: number;
  variacionReporte: number;
  matriculas: string[];
  paron: ParonArchivo;
}

const SIMULACION_POR_DEFECTO: ConfiguracionSimulacionArchivo = {
  cantidadVehiculos: 10,
  intervaloSegundos: 30,
  variacionReporte: 0.1,
  matriculas: [],
  paron: { habilitado: false, duracionSegundos: 60, frecuenciaSegundos: 300 },
};

// Comportamiento de la simulacion (cuantos vehiculos, que matriculas, si hay
// paron): no son credenciales, van en un archivo aparte de .env para poder
// armar distintos escenarios de prueba sin tocar el .env real
function leerConfiguracionSimulacion(): ConfiguracionSimulacionArchivo {
  const ruta = process.env.TRACKING_CONFIG_PATH ?? "./tracking.config.json";
  if (!existsSync(ruta)) {
    log.info(`No existe ${ruta}: se usan los valores de simulacion por defecto`);
    return SIMULACION_POR_DEFECTO;
  }
  const contenido = JSON.parse(readFileSync(ruta, "utf-8"));
  const simulacion: ConfiguracionSimulacionArchivo = {
    ...SIMULACION_POR_DEFECTO,
    ...contenido,
    paron: { ...SIMULACION_POR_DEFECTO.paron, ...contenido.paron },
  };
  validarConfiguracionSimulacion(simulacion, ruta);
  return simulacion;
}

// TRACKING_INTERVALO_SEGUNDOS manda sobre el archivo: en un PaaS es mas facil
// cambiar una variable de entorno que subir el archivo
function leerIntervaloSegundos(desdeArchivo: number): number {
  const valor = process.env.TRACKING_INTERVALO_SEGUNDOS;
  if (!valor) {
    return desdeArchivo;
  }
  const segundos = Number(valor);
  if (!Number.isFinite(segundos) || segundos <= 0) {
    throw new Error("TRACKING_INTERVALO_SEGUNDOS tiene que ser un numero mayor a 0");
  }
  return segundos;
}

function validarConfiguracionSimulacion(
  simulacion: ConfiguracionSimulacionArchivo,
  ruta: string,
): void {
  if (!Array.isArray(simulacion.matriculas)) {
    throw new Error(`${ruta}: "matriculas" tiene que ser una lista de strings`);
  }
  if (!(simulacion.intervaloSegundos > 0)) {
    throw new Error(`${ruta}: "intervaloSegundos" tiene que ser mayor a 0`);
  }
  if (simulacion.variacionReporte < 0 || simulacion.variacionReporte > 1) {
    throw new Error(`${ruta}: "variacionReporte" tiene que estar entre 0 y 1`);
  }
  if (
    simulacion.paron.habilitado &&
    (simulacion.paron.duracionSegundos <= 0 ||
      simulacion.paron.frecuenciaSegundos <= 0)
  ) {
    throw new Error(
      `${ruta}: "paron.duracionSegundos" y "paron.frecuenciaSegundos" tienen que ser mayores a 0`,
    );
  }
}

// Si arranca encendido (reportando) o apagado hasta que el nucleo lo encienda
// por la API de control
function leerEstadoInicial(): "encendido" | "apagado" {
  const valor = (process.env.ESTADO_INICIAL ?? "encendido").toLowerCase();
  if (valor !== "encendido" && valor !== "apagado") {
    throw new Error('ESTADO_INICIAL tiene que ser "encendido" o "apagado"');
  }
  return valor;
}

// Token que exige la API de control (header x-admin-token). En produccion es
// obligatorio: sin el, cualquiera podria apagar el nodo
function leerNodoToken(): string | undefined {
  const token = process.env.NODO_TOKEN || undefined;
  if (!token && process.env.NODE_ENV === "production") {
    throw new Error("Falta la variable de entorno NODO_TOKEN (obligatoria en produccion)");
  }
  return token;
}

const simulacion = leerConfiguracionSimulacion();
const kafkaUsername = requerida("KAFKA_USERNAME");

export const config = {
  // Nombre del nodo: va en cada evento (campo proveedor) y tiene que
  // coincidir con el nombre con que se lo da de alta en el backoffice
  nombre: process.env.TRACKING_PROVEEDOR || kafkaUsername,
  puerto: Number(process.env.PORT ?? 3100),
  nodoToken: leerNodoToken(),
  estadoInicial: leerEstadoInicial(),
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? "localhost:29092").split(","),
  kafkaUsername,
  kafkaPassword: requerida("KAFKA_PASSWORD"),
  kafkaCaCertPath: process.env.KAFKA_CA_CERT_PATH ?? "./kafka-ca.pem",
  kafkaTopic: process.env.KAFKA_TOPIC ?? "tracking-eventos",
  cantidadVehiculos: simulacion.cantidadVehiculos,
  intervaloMs: leerIntervaloSegundos(simulacion.intervaloSegundos) * 1000,
  variacionReporte: simulacion.variacionReporte,
  matriculas: simulacion.matriculas,
  paron: {
    habilitado: simulacion.paron.habilitado,
    duracionMs: simulacion.paron.duracionSegundos * 1000,
    frecuenciaMs: simulacion.paron.frecuenciaSegundos * 1000,
  },
};
