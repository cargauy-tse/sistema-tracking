import { Producer } from "kafkajs";
import { config } from "./config";
import { avanzar, crearVehiculos, Vehiculo } from "./vehiculo";
import { construirEvento } from "./evento";

interface EstadoVehiculo {
  vehiculo: Vehiculo;
  // eventos que no se mandaron porque el paron estaba activo
  pendientes: number;
}

export type EstadoSimulacion = "ENCENDIDO" | "APAGADO";

/** Lo que devuelve GET /estado de la API de control. */
export interface ResumenSimulacion {
  nombre: string;
  estado: EstadoSimulacion;
  vehiculos: number;
  eventosEnviados: number;
  ultimoEnvio: string | null;
  ultimoError: string | null;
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
 * El nucleo lo enciende y apaga por la API de control (ver api.ts). Apagado
 * no es lo mismo que el paron: no se acumula nada, los vehiculos
 * simplemente no reportan. Los vehiculos se crean una sola vez y se
 * conservan entre un apagado y el siguiente encendido.
 */
export class Simulador {
  private readonly estados: Map<string, EstadoVehiculo>;
  private readonly estadoParon = { activo: false };
  private readonly temporizadores = new Map<string, NodeJS.Timeout>();
  private detenerParon: () => void = () => {};
  private encendido = false;
  private eventosEnviados = 0;
  private ultimoEnvio: Date | null = null;
  private ultimoError: string | null = null;

  constructor(private readonly productor: Producer) {
    const vehiculos: Vehiculo[] = crearVehiculos(
      config.matriculas.length > 0 ? config.matriculas : config.cantidadVehiculos,
    );
    console.log(
      `Simulando ${vehiculos.length} vehiculos en viaje: ` +
        vehiculos.map((vehiculo) => vehiculo.matricula).join(", "),
    );
    this.estados = new Map(
      vehiculos.map((vehiculo) => [vehiculo.matricula, { vehiculo, pendientes: 0 }]),
    );
  }

  /** Empieza a reportar. Si ya estaba encendido no hace nada. */
  encender(): void {
    if (this.encendido) {
      return;
    }
    this.encendido = true;
    for (const estado of this.estados.values()) {
      this.programar(estado, Math.random() * config.intervaloMs);
    }
    if (config.paron.habilitado) {
      this.detenerParon = this.iniciarCicloDeParon();
    }
    console.log(`Nodo ${config.nombre} encendido`);
  }

  /** Deja de reportar y descarta lo acumulado. Si ya estaba apagado no hace nada. */
  apagar(): void {
    if (!this.encendido) {
      return;
    }
    this.encendido = false;
    for (const temporizador of this.temporizadores.values()) {
      clearTimeout(temporizador);
    }
    this.temporizadores.clear();
    this.detenerParon();
    this.detenerParon = () => {};
    this.estadoParon.activo = false;
    for (const estado of this.estados.values()) {
      estado.pendientes = 0;
    }
    console.log(`Nodo ${config.nombre} apagado`);
  }

  resumen(): ResumenSimulacion {
    return {
      nombre: config.nombre,
      estado: this.encendido ? "ENCENDIDO" : "APAGADO",
      vehiculos: this.estados.size,
      eventosEnviados: this.eventosEnviados,
      ultimoEnvio: this.ultimoEnvio?.toISOString() ?? null,
      ultimoError: this.ultimoError,
    };
  }

  private programar(estado: EstadoVehiculo, demoraMs: number): void {
    const temporizador = setTimeout(() => {
      if (!this.encendido) {
        return;
      }
      if (this.estadoParon.activo) {
        estado.pendientes++;
      } else {
        this.reportar(estado.vehiculo).catch((err) =>
          this.registrarError(`Error enviando el evento de ${estado.vehiculo.matricula}`, err),
        );
      }
      this.programar(estado, proximoReporteMs());
    }, demoraMs);
    this.temporizadores.set(estado.vehiculo.matricula, temporizador);
  }

  private async reportar(vehiculo: Vehiculo, timestamp: Date = new Date()): Promise<void> {
    avanzar(vehiculo);
    const [resultado] = await this.productor.send({
      topic: config.kafkaTopic,
      messages: [
        {
          key: vehiculo.matricula,
          value: JSON.stringify(construirEvento(vehiculo, config.nombre, timestamp)),
        },
      ],
    });
    this.eventosEnviados++;
    this.ultimoEnvio = new Date();
    this.ultimoError = null;
    console.log(
      `${vehiculo.matricula} -> particion ${resultado.partition}, offset ${resultado.baseOffset}`,
    );
  }

  private registrarError(mensaje: string, err: unknown): void {
    this.ultimoError = `${mensaje}: ${err instanceof Error ? err.message : String(err)}`;
    console.error(mensaje, err);
  }

  // Cada paron.frecuenciaMs de funcionamiento normal, pausa paron.duracionMs y
  // al volver descarga lo acumulado; se reprograma a si mismo (como programar)
  private iniciarCicloDeParon(): () => void {
    let temporizadorActual: NodeJS.Timeout | undefined;

    const esperarProximoParon = () => {
      temporizadorActual = setTimeout(() => {
        this.estadoParon.activo = true;
        console.log(
          `Paron: los vehiculos dejan de reportar por ${config.paron.duracionMs} ms`,
        );
        temporizadorActual = setTimeout(() => {
          this.estadoParon.activo = false;
          console.log("Fin del paron: los vehiculos descargan lo acumulado");
          for (const estado of this.estados.values()) {
            this.descargarPendientes(estado).catch((err) =>
              this.registrarError(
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
  // primero, para que el nucleo reconstruya la ruta en orden. Si apagan el
  // nodo a mitad de la descarga, corta ahi.
  private async descargarPendientes(estado: EstadoVehiculo): Promise<void> {
    const cantidad = estado.pendientes;
    if (cantidad === 0) {
      return;
    }
    estado.pendientes = 0;
    console.log(
      `${estado.vehiculo.matricula} descarga ${cantidad} evento(s) acumulado(s)`,
    );
    const ahora = Date.now();
    for (let i = cantidad; i >= 1 && this.encendido; i--) {
      await this.reportar(estado.vehiculo, new Date(ahora - i * config.intervaloMs));
    }
  }
}

function proximoReporteMs(): number {
  const variacion = (Math.random() * 2 - 1) * config.variacionReporte;
  return config.intervaloMs * (1 + variacion);
}
