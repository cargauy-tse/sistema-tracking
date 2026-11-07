import pino from "pino";
import { trazaActual } from "./traza";

/**
 * Logs en JSON, una linea por log, por stdout. Cada log lleva el nodo y,
 * si corre dentro de una operacion (un pedido a la API de control o el envio
 * de un evento), su `traceId`/`spanId` (ver traza.ts).
 *
 * Nivel con LOG_LEVEL (por defecto info). Para leerlos en desarrollo:
 * `npm run dev:legible`.
 */
export const log = pino({
  level: process.env.LOG_LEVEL ?? "info",
  messageKey: "message",
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (nivel) => ({ level: nivel }),
  },
  base: {
    servicio: "sistema-tracking",
    // Como config.nombre; no se importa config porque config loguea al cargarse
    nodo: process.env.TRACKING_PROVEEDOR || process.env.KAFKA_USERNAME,
  },
  mixin: () => ({ ...trazaActual() }),
});
