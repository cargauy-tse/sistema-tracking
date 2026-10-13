import "dotenv/config";
import { productor } from "./kafka";
import { iniciarSimulacion } from "./simulador";

async function main(): Promise<void> {
  await productor.connect();
  console.log("Conectado a Kafka");

  const intervalo = iniciarSimulacion(productor);

  const apagar = async () => {
    clearInterval(intervalo);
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
