import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Identificador de correlacion de una operacion, en el formato de W3C Trace
 * Context. Viaja entre componentes en el header `traceparent`
 * (`00-<traceId>-<spanId>-01`) y cada log lo lleva como `traceId`/`spanId`
 * (ver log.ts). El traceId es el de toda la operacion, en todos los
 * componentes; el spanId es el del tramo que la procesa en este nodo.
 *
 * Cada evento de tracking es una operacion propia: sale a Kafka con su
 * `traceparent` en los headers y la ingesta del nucleo lo continua.
 */
export interface ContextoTraza {
  traceId: string;
  spanId: string;
}

export const HEADER_TRAZA = "traceparent";
export const HEADER_RESPUESTA = "x-trace-id";

const TRACEPARENT = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}(-.*)?$/;
const TRACE_ID_NULO = "0".repeat(32);
const SPAN_ID_NULO = "0".repeat(16);

const almacen = new AsyncLocalStorage<ContextoTraza>();

/** La traza activa (la del pedido en curso), o undefined. */
export function trazaActual(): ContextoTraza | undefined {
  return almacen.getStore();
}

/** El `traceparent` para mandar a otro componente, o undefined si no hay traza. */
export function traceparentActual(): string | undefined {
  const contexto = almacen.getStore();
  return contexto && `00-${contexto.traceId}-${contexto.spanId}-01`;
}

/** El traceId de un `traceparent`, o undefined si no es valido. */
export function traceIdDe(traceparent: string | undefined): string | undefined {
  const partes = traceparent?.trim().match(TRACEPARENT);
  if (!partes) return undefined;
  const [, version, traceId, spanId, extra] = partes;
  // La version ff esta prohibida, y la 00 no admite campos de mas
  if (version === "ff" || (version === "00" && extra !== undefined)) return undefined;
  if (traceId === TRACE_ID_NULO || spanId === SPAN_ID_NULO) return undefined;
  return traceId;
}

/**
 * Corre `fn` como un tramo nuevo de la operacion que viene en `traceparent`,
 * o de una operacion nueva si no viene o es invalido.
 */
export function conTraza<T>(traceparent: string | undefined, fn: () => T): T {
  const contexto = {
    traceId: traceIdDe(traceparent) ?? aleatorio(16, TRACE_ID_NULO),
    spanId: aleatorio(8, SPAN_ID_NULO),
  };
  return almacen.run(contexto, fn);
}

/**
 * Corre `fn` fuera de toda traza: lo que programe (timers) no queda atado a
 * la operacion en curso.
 */
export function sinTraza<T>(fn: () => T): T {
  return almacen.exit(fn);
}

/**
 * Middleware de Express: cada pedido corre con la traza que trae (o una
 * nueva), devuelve el traceId en `x-trace-id` y se loguea al terminar con su
 * resultado y duracion, salvo /health.
 */
export function middlewareTraza(alTerminar: (req: Request, res: Response, ms: number) => void) {
  return (req: Request, res: Response, next: NextFunction) => {
    conTraza(req.header(HEADER_TRAZA), () => {
      const contexto = trazaActual()!;
      res.setHeader(HEADER_RESPUESTA, contexto.traceId);
      const inicio = process.hrtime.bigint();
      // El evento puede emitirse fuera del contexto del pedido: se lo restaura
      res.on("finish", () => {
        almacen.run(contexto, () =>
          alTerminar(req, res, Number(process.hrtime.bigint() - inicio) / 1e6),
        );
      });
      next();
    });
  };
}

function aleatorio(bytes: number, nulo: string): string {
  let valor: string;
  do {
    valor = randomBytes(bytes).toString("hex");
  } while (valor === nulo);
  return valor;
}
