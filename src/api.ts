import { timingSafeEqual } from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { log } from "./log";
import { Simulador } from "./simulador";
import { middlewareTraza } from "./traza";

/**
 * API de control del nodo: el nucleo de carga.uy la usa para encender,
 * apagar y consultar el estado del nodo (pagina de nodos perifericos del
 * backoffice). Es un canal de control aparte: los eventos de tracking siguen
 * yendo solo por Kafka (one-way).
 *
 * Si hay token, /estado, /encender y /apagar exigen el header
 * `x-admin-token`. /health queda abierto para el health check del PaaS.
 */
export function crearApi(simulador: Simulador, token: string | undefined): express.Express {
  const app = express();
  app.disable("x-powered-by");

  // Cada pedido corre con la traza que manda el nucleo (header traceparent) y
  // se loguea al terminar; /health no, porque lo consulta el PaaS todo el tiempo
  app.use(
    middlewareTraza((req, res, ms) => {
      if (req.path === "/health") return;
      const datos = { metodo: req.method, ruta: req.path, estado: res.statusCode, duracionMs: Math.round(ms) };
      if (res.statusCode >= 500) {
        log.warn(datos, `${req.method} ${req.path} -> ${res.statusCode}`);
      } else {
        log.info(datos, `${req.method} ${req.path} -> ${res.statusCode}`);
      }
    }),
  );

  app.get("/health", (_req, res) => {
    res.json({ estado: "ok" });
  });

  const autenticado = (req: Request, res: Response, next: NextFunction) => {
    if (token && !tokenValido(req.header("x-admin-token"), token)) {
      res.status(401).json({ error: "Falta o es inválido el header x-admin-token" });
      return;
    }
    next();
  };

  app.get("/estado", autenticado, (_req, res) => {
    res.json(simulador.resumen());
  });

  // Idempotentes: encender un nodo encendido (o apagar uno apagado) no hace nada
  app.post("/encender", autenticado, (_req, res) => {
    simulador.encender();
    res.json(simulador.resumen());
  });

  app.post("/apagar", autenticado, (_req, res) => {
    simulador.apagar();
    res.json(simulador.resumen());
  });

  return app;
}

// Comparacion en tiempo constante, para no filtrar el token por tiempos de respuesta
function tokenValido(recibido: string | undefined, esperado: string): boolean {
  if (!recibido) {
    return false;
  }
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
