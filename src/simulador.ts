import { Producer } from "kafkajs";
import { config } from "./config";
import { avanzar, crearVehiculos, Vehiculo } from "./vehiculo";
import { construirEvento } from "./evento";

interface EstadoVehiculo {
  vehiculo: Vehiculo;
  // eventos que no se mandaron porque el paron estaba activo
  pendientes: number;
}

/**
 * Cada vehiculo reporta por su cuenta: el primero arranca en un momento al
 * azar dentro del intervalo y despues sigue cada ~intervalo, asi los eventos
 * se reparten en el tiempo en vez de salir todos juntos.
 *
 * Si `config.paron.habilitado`, cada `paron.frecuenciaMs` de funcionamiento
 * normal todos los vehiculos dejan de reportar durante `paron.duracionMs`;
 * al terminar, cada uno manda de golpe los eventos que se perdio (con
 * timestamps retroactivos), simulando que recupero la cobertura y descargo
 * lo acumulado (el pico de ~300 eventos/s de la letra).
 *
 * @returns una funcion que detiene la simulacion
 */
export function iniciarSimulacion(productor: Producer): () => void {
  const vehiculos: Vehiculo[] = crearVehiculos(
    config.matriculas.length > 0 ? config.matriculas : config.cantidadVehiculos,
  );
  console.log(
    `Simulando ${vehiculos.length} vehiculos en viaje: ` +
      vehiculos.map((vehiculo) => vehiculo.matricula).join(", "),
  );

  const estados = new Map<string, EstadoVehiculo>(
    vehiculos.map((vehiculo) => [vehiculo.matricula, { vehiculo, pendientes: 0 }]),
  );
  const estadoParon = { activo: false };

  const temporizadores = new Map<string, NodeJS.Timeout>();
  const programar = (estado: EstadoVehiculo, demoraMs: number) => {
    const temporizador = setTimeout(() => {
      if (estadoParon.activo) {
        estado.pendientes++;
      } else {
        reportar(productor, estado.vehiculo).catch((err) =>
          console.error(`Error enviando el evento de ${estado.vehiculo.matricula}`, err),
        );
      }
      programar(estado, proximoReporteMs());
    }, demoraMs);
    temporizadores.set(estado.vehiculo.matricula, temporizador);
  };

  for (const estado of estados.values()) {
    programar(estado, Math.random() * config.intervaloMs);
  }

  const detenerParon = config.paron.habilitado
    ? iniciarCicloDeParon(productor, estados, estadoParon)
    : () => {};

  return () => {
    for (const temporizador of temporizadores.values()) {
      clearTimeout(temporizador);
    }
    detenerParon();
  };
}

function proximoReporteMs(): number {
  const variacion = (Math.random() * 2 - 1) * config.variacionReporte;
  return config.intervaloMs * (1 + variacion);
}

async function reportar(
  productor: Producer,
  vehiculo: Vehiculo,
  timestamp: Date = new Date(),
): Promise<void> {
  avanzar(vehiculo);
  const [resultado] = await productor.send({
    topic: config.kafkaTopic,
    messages: [
      {
        key: vehiculo.matricula,
        value: JSON.stringify(construirEvento(vehiculo, timestamp)),
      },
    ],
  });
  console.log(
    `${vehiculo.matricula} -> particion ${resultado.partition}, offset ${resultado.baseOffset}`,
  );
}

// Cada paron.frecuenciaMs de funcionamiento normal, pausa paron.duracionMs y
// al volver descarga lo acumulado; se reprograma a si mismo (como
// "programar" en iniciarSimulacion)
function iniciarCicloDeParon(
  productor: Producer,
  estados: Map<string, EstadoVehiculo>,
  estadoParon: { activo: boolean },
): () => void {
  let temporizadorActual: NodeJS.Timeout | undefined;

  const esperarProximoParon = () => {
    temporizadorActual = setTimeout(() => {
      estadoParon.activo = true;
      console.log(
        `Paron: los vehiculos dejan de reportar por ${config.paron.duracionMs} ms`,
      );
      temporizadorActual = setTimeout(() => {
        estadoParon.activo = false;
        console.log("Fin del paron: los vehiculos descargan lo acumulado");
        for (const estado of estados.values()) {
          descargarPendientes(productor, estado).catch((err) =>
            console.error(
              `Error descargando el backlog de ${estado.vehiculo.matricula}`,
              err,
            ),
          );
        }
        esperarProximoParon();
      }, config.paron.duracionMs);
    }, config.paron.frecuenciaMs);
  };

  esperarProximoParon();
  return () => {
    if (temporizadorActual) {
      clearTimeout(temporizadorActual);
    }
  };
}

// Manda los eventos pendientes de un vehiculo con timestamps retroactivos
// (uno por cada intervalo que se perdio durante el paron), el mas viejo
// primero, para que el nucleo reconstruya la ruta en orden
async function descargarPendientes(
  productor: Producer,
  estado: EstadoVehiculo,
): Promise<void> {
  const cantidad = estado.pendientes;
  if (cantidad === 0) {
    return;
  }
  estado.pendientes = 0;
  console.log(
    `${estado.vehiculo.matricula} descarga ${cantidad} evento(s) acumulado(s)`,
  );
  const ahora = Date.now();
  for (let i = cantidad; i >= 1; i--) {
    await reportar(productor, estado.vehiculo, new Date(ahora - i * config.intervaloMs));
  }
}
