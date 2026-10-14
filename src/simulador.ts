import { Producer } from "kafkajs";
import { config } from "./config";
import { avanzar, crearVehiculos, Vehiculo } from "./vehiculo";
import { construirEvento } from "./evento";

// Un GPS real no reporta exactamente cada intervalo: cada reporte se corre
// hasta un 10% para adelante o para atras
const VARIACION = 0.1;

/**
 * Cada vehiculo reporta por su cuenta: el primero arranca en un momento al
 * azar dentro del intervalo y despues sigue cada ~intervalo, asi los eventos
 * se reparten en el tiempo en vez de salir todos juntos.
 *
 * @returns una funcion que detiene la simulacion
 */
export function iniciarSimulacion(productor: Producer): () => void {
  const vehiculos: Vehiculo[] = crearVehiculos(config.cantidadVehiculos);
  console.log(
    `Simulando ${vehiculos.length} vehiculos en viaje: ` +
      vehiculos.map((vehiculo) => vehiculo.matricula).join(", "),
  );

  const temporizadores = new Map<string, NodeJS.Timeout>();

  const programar = (vehiculo: Vehiculo, demoraMs: number) => {
    const temporizador = setTimeout(() => {
      reportar(productor, vehiculo).catch((err) =>
        console.error(`Error enviando el evento de ${vehiculo.matricula}`, err),
      );
      programar(vehiculo, proximoReporteMs());
    }, demoraMs);
    temporizadores.set(vehiculo.matricula, temporizador);
  };

  for (const vehiculo of vehiculos) {
    programar(vehiculo, Math.random() * config.intervaloMs);
  }

  return () => {
    for (const temporizador of temporizadores.values()) {
      clearTimeout(temporizador);
    }
  };
}

function proximoReporteMs(): number {
  const variacion = (Math.random() * 2 - 1) * VARIACION;
  return config.intervaloMs * (1 + variacion);
}

async function reportar(productor: Producer, vehiculo: Vehiculo): Promise<void> {
  avanzar(vehiculo);
  const [resultado] = await productor.send({
    topic: config.kafkaTopic,
    messages: [
      {
        key: vehiculo.matricula,
        value: JSON.stringify(construirEvento(vehiculo)),
      },
    ],
  });
  console.log(
    `${vehiculo.matricula} -> particion ${resultado.partition}, offset ${resultado.baseOffset}`,
  );
}
