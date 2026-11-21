import { timingSafeEqual } from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { log } from "./log";
import { RECORRIDO_DEMO } from "./demo/recorrido";
import { RecorridoRechazado, Simulador } from "./simulador";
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

  app.post("/demo/recorrido", autenticado, express.json(), (req, res) => {
    const matricula = String(req.body?.matricula ?? "").trim().toUpperCase();
    const duracionSegundos = Number(req.body?.duracionSegundos ?? DURACION_MAXIMA_DEMO_SEGUNDOS);
    if (!MATRICULA.test(matricula)) {
      res.status(400).json({ error: "matricula tiene que tener el formato SBA1234" });
      return;
    }
    if (!(duracionSegundos >= 1 && duracionSegundos <= DURACION_MAXIMA_DEMO_SEGUNDOS)) {
      res.status(400).json({
        error: `duracionSegundos tiene que estar entre 1 y ${DURACION_MAXIMA_DEMO_SEGUNDOS}`,
      });
      return;
    }
    const intervaloMs = (duracionSegundos * 1000) / (RECORRIDO_DEMO.length - 1);
    try {
      simulador.reproducirRecorrido(matricula, RECORRIDO_DEMO, intervaloMs);
    } catch (err) {
      if (err instanceof RecorridoRechazado) {
        res.status(409).json({ error: err.message });
        return;
      }
      throw err;
    }
    res.status(202).json({
      matricula,
      puntos: RECORRIDO_DEMO.length,
      duracionSegundos,
    });
  });

  app.delete("/demo/recorrido/:matricula", autenticado, (req, res) => {
    const matricula = String(req.params.matricula).toUpperCase();
    if (!simulador.detenerRecorrido(matricula)) {
      res.status(404).json({ error: `${matricula} no esta reproduciendo un recorrido` });
      return;
    }
    res.status(204).end();
  });

  return app;
}

const MATRICULA = /^[A-Z]{3}\d{4}$/;
const DURACION_MAXIMA_DEMO_SEGUNDOS = 30;

// Comparacion en tiempo constante, para no filtrar el token por tiempos de respuesta
function tokenValido(recibido: string | undefined, esperado: string): boolean {
  if (!recibido) {
    return false;
  }
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}
