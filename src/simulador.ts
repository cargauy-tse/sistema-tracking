import { Producer } from "kafkajs";
import { config } from "./config";
import { avanzar, crearVehiculos, Vehiculo } from "./vehiculo";
import { construirEvento } from "./evento";
import { PuntoRecorrido } from "./demo/recorrido";
import { log } from "./log";
import { conTraza, HEADER_TRAZA, sinTraza, traceparentActual } from "./traza";

interface EstadoVehiculo {
  vehiculo: Vehiculo;
  // eventos que no se mandaron porque el paron estaba activo
  pendientes: number;
}

export type EstadoSimulacion = "ENCENDIDO" | "APAGADO";

export class RecorridoRechazado extends Error {}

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
  private readonly recorridos = new Map<string, NodeJS.Timeout>();
  private detenerParon: () => void = () => {};
  private encendido = false;
  private eventosEnviados = 0;
  private ultimoEnvio: Date | null = null;
  private ultimoError: string | null = null;

  constructor(private readonly productor: Producer) {
    const vehiculos: Vehiculo[] = crearVehiculos(
      config.matriculas.length > 0 ? config.matriculas : config.cantidadVehiculos,
    );
    log.info(
      { matriculas: vehiculos.map((vehiculo) => vehiculo.matricula) },
      `Simulando ${vehiculos.length} vehiculos en viaje`,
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
    // Lo encienden desde un pedido a la API de control: los reportes no son
    // parte de ese pedido (cada evento tiene su propia traza)
    sinTraza(() => {
      for (const estado of this.estados.values()) {
        this.programar(estado, Math.random() * config.intervaloMs);
      }
      if (config.paron.habilitado) {
        this.detenerParon = this.iniciarCicloDeParon();
      }
    });
    log.info(`Nodo ${config.nombre} encendido`);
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
    for (const matricula of [...this.recorridos.keys()]) {
      this.detenerRecorrido(matricula);
    }
    this.detenerParon();
    this.detenerParon = () => {};
    this.estadoParon.activo = false;
    for (const estado of this.estados.values()) {
      estado.pendientes = 0;
    }
    log.info(`Nodo ${config.nombre} apagado`);
  }

  /**
   * Reporta las posiciones de un recorrido fijo para una matricula, una cada
   * `intervaloMs` y con el timestamp del momento del envio. Si esa matricula
   * ya estaba reproduciendo un recorrido, lo reemplaza.
   */
  reproducirRecorrido(
    matricula: string,
    puntos: readonly PuntoRecorrido[],
    intervaloMs: number,
  ): void {
    if (!this.encendido) {
      throw new RecorridoRechazado("El nodo esta apagado");
    }
    // Sus posiciones al azar se mezclarian con las del recorrido
    if (this.estados.has(matricula)) {
      throw new RecorridoRechazado(`El nodo ya simula la matricula ${matricula}`);
    }
    this.detenerRecorrido(matricula);
    log.info(
      { matricula, puntos: puntos.length, intervaloMs },
      `${matricula} empieza a reproducir un recorrido de ${puntos.length} puntos`,
    );
    sinTraza(() => this.reportarPunto(matricula, puntos, 0, intervaloMs));
  }

  /** Devuelve si la matricula estaba reproduciendo un recorrido. */
  detenerRecorrido(matricula: string): boolean {
    const temporizador = this.recorridos.get(matricula);
    if (!temporizador) {
      return false;
    }
    clearTimeout(temporizador);
    this.recorridos.delete(matricula);
    log.info({ matricula }, `${matricula} deja de reproducir su recorrido`);
    return true;
  }

  private reportarPunto(
    matricula: string,
    puntos: readonly PuntoRecorrido[],
    indice: number,
    intervaloMs: number,
  ): void {
    this.reportar({ matricula, ...puntos[indice] }).catch(() => {});
    if (indice === puntos.length - 1) {
      this.recorridos.delete(matricula);
      log.info({ matricula }, `${matricula} termino su recorrido`);
      return;
    }
    this.recorridos.set(
      matricula,
      setTimeout(() => this.reportarPunto(matricula, puntos, indice + 1, intervaloMs), intervaloMs),
    );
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
        avanzar(estado.vehiculo);
        // El error ya lo registro reportar, con la traza del evento
        this.reportar(estado.vehiculo).catch(() => {});
      }
      this.programar(estado, proximoReporteMs());
    }, demoraMs);
    this.temporizadores.set(estado.vehiculo.matricula, temporizador);
  }

  // Cada evento es una operacion propia: sale con su traza en el header
  // traceparent, que la ingesta del nucleo continua al guardarlo
  private reportar(vehiculo: Vehiculo, timestamp: Date = new Date()): Promise<void> {
    return conTraza(undefined, async () => {
      try {
        await this.enviar(vehiculo, timestamp);
      } catch (err) {
        // Se loguea aca para que el error lleve la traza del evento
        this.registrarError(`Error enviando el evento de ${vehiculo.matricula}`, err);
        throw err;
      }
    });
  }

  private async enviar(vehiculo: Vehiculo, timestamp: Date): Promise<void> {
    const [resultado] = await this.productor.send({
      topic: config.kafkaTopic,
      messages: [
        {
          key: vehiculo.matricula,
          value: JSON.stringify(construirEvento(vehiculo, config.nombre, timestamp)),
          headers: { [HEADER_TRAZA]: traceparentActual()! },
        },
      ],
    });
    this.eventosEnviados++;
    this.ultimoEnvio = new Date();
    this.ultimoError = null;
    log.info(
      {
        matricula: vehiculo.matricula,
        timestamp: timestamp.toISOString(),
        particion: resultado.partition,
        offset: resultado.baseOffset,
      },
      `${vehiculo.matricula} -> particion ${resultado.partition}, offset ${resultado.baseOffset}`,
    );
  }

  private registrarError(mensaje: string, err: unknown): void {
    this.ultimoError = `${mensaje}: ${err instanceof Error ? err.message : String(err)}`;
    log.error({ err }, mensaje);
  }

  // Cada paron.frecuenciaMs de funcionamiento normal, pausa paron.duracionMs y
  // al volver descarga lo acumulado; se reprograma a si mismo (como programar)
  private iniciarCicloDeParon(): () => void {
    let temporizadorActual: NodeJS.Timeout | undefined;

    const esperarProximoParon = () => {
      temporizadorActual = setTimeout(() => {
        this.estadoParon.activo = true;
        log.info(`Paron: los vehiculos dejan de reportar por ${config.paron.duracionMs} ms`);
        temporizadorActual = setTimeout(() => {
          this.estadoParon.activo = false;
          log.info("Fin del paron: los vehiculos descargan lo acumulado");
          for (const estado of this.estados.values()) {
            // Corta en el primer evento que falla; el error ya lo registro
            // reportar, con la traza de ese evento
            this.descargarPendientes(estado).catch(() => {});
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
    log.info(
      { matricula: estado.vehiculo.matricula, cantidad },
      `${estado.vehiculo.matricula} descarga ${cantidad} evento(s) acumulado(s)`,
    );
    const ahora = Date.now();
    for (let i = cantidad; i >= 1 && this.encendido; i--) {
      avanzar(estado.vehiculo);
      await this.reportar(estado.vehiculo, new Date(ahora - i * config.intervaloMs));
    }
  }
}

function proximoReporteMs(): number {
  const variacion = (Math.random() * 2 - 1) * config.variacionReporte;
  return config.intervaloMs * (1 + variacion);
}
