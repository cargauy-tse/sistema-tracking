import "dotenv/config";
import { crearApi } from "./api";
import { config } from "./config";
import { productor } from "./kafka";
import { Simulador } from "./simulador";

async function main(): Promise<void> {
  await productor.connect();
  console.log("Conectado a Kafka");

  const simulador = new Simulador(productor);
  if (config.estadoInicial === "encendido") {
    simulador.encender();
  } else {
    console.log(`Nodo ${config.nombre} arranca apagado: se enciende por la API de control`);
  }

  if (!config.nodoToken) {
    console.warn("NODO_TOKEN sin definir: la API de control no exige autenticacion");
  }
  const servidor = crearApi(simulador, config.nodoToken).listen(config.puerto, () =>
    console.log(`API de control del nodo ${config.nombre} escuchando en puerto ${config.puerto}`),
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
  console.error("No se pudo iniciar el nodo de tracking", err);
  process.exit(1);
});
