import { existsSync, readFileSync } from "fs";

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
    console.log(
      `No existe ${ruta}: se usan los valores de simulacion por defecto`,
    );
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

function validarConfiguracionSimulacion(
  simulacion: ConfiguracionSimulacionArchivo,
  ruta: string,
): void {
  if (!Array.isArray(simulacion.matriculas)) {
    throw new Error(`${ruta}: "matriculas" tiene que ser una lista de strings`);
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

const simulacion = leerConfiguracionSimulacion();

export const config = {
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? "localhost:29092").split(","),
  kafkaUsername: requerida("KAFKA_USERNAME"),
  kafkaPassword: requerida("KAFKA_PASSWORD"),
  kafkaCaCertPath: process.env.KAFKA_CA_CERT_PATH ?? "./kafka-ca.pem",
  kafkaTopic: process.env.KAFKA_TOPIC ?? "tracking-eventos",
  cantidadVehiculos: simulacion.cantidadVehiculos,
  intervaloMs: simulacion.intervaloSegundos * 1000,
  variacionReporte: simulacion.variacionReporte,
  matriculas: simulacion.matriculas,
  paron: {
    habilitado: simulacion.paron.habilitado,
    duracionMs: simulacion.paron.duracionSegundos * 1000,
    frecuenciaMs: simulacion.paron.frecuenciaSegundos * 1000,
  },
};
