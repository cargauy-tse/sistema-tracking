import { writeFileSync } from "fs";
import { RECORRIDO_DEMO } from "../src/demo/recorrido";

// El emulador de Android reproduce el GPX respetando la diferencia entre los
// <time>: con la misma duracion que POST /demo/recorrido, van a la par
const duracionSegundos = Number(process.argv[2] ?? 30);
const intervaloMs = (duracionSegundos * 1000) / (RECORRIDO_DEMO.length - 1);
const salida = "demo/recorrido-demo.gpx";
const inicio = Date.UTC(2026, 0, 1);

const puntos = RECORRIDO_DEMO.map(({ lat, lon }, i) => {
  const time = new Date(inicio + Math.round(i * intervaloMs)).toISOString();
  return `      <trkpt lat="${lat}" lon="${lon}"><time>${time}</time></trkpt>`;
});

writeFileSync(
  salida,
  `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="sistema-tracking" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Montevideo - Colonia con desvio por Nueva Helvecia</name>
    <trkseg>
${puntos.join("\n")}
    </trkseg>
  </trk>
</gpx>
`,
);
console.log(`${salida}: ${puntos.length} puntos en ${duracionSegundos} s`);
