import "dotenv/config";
import { crearApi } from "./api";
import { config } from "./config";
import { productor } from "./kafka";
import { log } from "./log";
import { Simulador } from "./simulador";

async function main(): Promise<void> {
  await productor.connect();
  log.info("Conectado a Kafka");

  const simulador = new Simulador(productor);
  if (config.estadoInicial === "encendido") {
    simulador.encender();
  } else {
    log.info(`Nodo ${config.nombre} arranca apagado: se enciende por la API de control`);
  }

  if (!config.nodoToken) {
    log.warn("NODO_TOKEN sin definir: la API de control no exige autenticacion");
  }
  const servidor = crearApi(simulador, config.nodoToken).listen(config.puerto, () =>
    log.info(`API de control del nodo ${config.nombre} escuchando en puerto ${config.puerto}`),
  );

  const apagar = async () => {
    simulador.apagar();
    servidor.close();
    await productor.disconnect();
    process.exit(0);
  };
  process.on("SIGINT", apagar);
  process.on("SIGTERM", apagar);
}

main().catch((err) => {
  log.fatal({ err }, "No se pudo iniciar el nodo de tracking");
  process.exit(1);
});
