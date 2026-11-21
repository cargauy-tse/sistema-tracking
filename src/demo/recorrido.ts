export interface PuntoRecorrido {
  lat: number;
  lon: number;
}

// Viaje de demo del Puerto de Montevideo al Puerto de Colonia por Ruta 1. Los
// puntos salen del trazado de OpenStreetMap, cada ~4 km, salvo en el desvio
// (cada ~700 m), que deja la Ruta 1 por la Ruta 53, entra a Nueva Helvecia y
// vuelve por la Ruta 52 y Colonia Valdense (hasta ~4 km fuera de la ruta)

const haciaElDesvio: PuntoRecorrido[] = [
  { lat: -34.90488, lon: -56.210969 },
  { lat: -34.879636, lon: -56.203528 },
  { lat: -34.87099, lon: -56.241287 },
  { lat: -34.852873, lon: -56.275146 },
  { lat: -34.839317, lon: -56.314693 },
  { lat: -34.815212, lon: -56.342712 },
  { lat: -34.782277, lon: -56.356158 },
  { lat: -34.767587, lon: -56.393496 },
  { lat: -34.749914, lon: -56.431275 },
  { lat: -34.727295, lon: -56.465511 },
  { lat: -34.706694, lon: -56.501537 },
  { lat: -34.687269, lon: -56.538744 },
  { lat: -34.667838, lon: -56.575939 },
  { lat: -34.648033, lon: -56.612414 },
  { lat: -34.622727, lon: -56.641562 },
  { lat: -34.600903, lon: -56.676508 },
  { lat: -34.58231, lon: -56.712597 },
  { lat: -34.55827, lon: -56.745078 },
  { lat: -34.536418, lon: -56.780174 },
  { lat: -34.514961, lon: -56.814601 },
  { lat: -34.49311, lon: -56.849679 },
  { lat: -34.47124, lon: -56.88473 },
  { lat: -34.449345, lon: -56.91975 },
  { lat: -34.427414, lon: -56.954728 },
  { lat: -34.405485, lon: -56.989698 },
  { lat: -34.383535, lon: -57.024639 },
  { lat: -34.364899, lon: -57.061912 },
  { lat: -34.356288, lon: -57.103792 },
  { lat: -34.350641, lon: -57.147135 },
  { lat: -34.345159, lon: -57.19052 },
  { lat: -34.339527, lon: -57.233868 },
];

const desvio: PuntoRecorrido[] = [
  { lat: -34.333855, lon: -57.232285 },
  { lat: -34.32769, lon: -57.232727 },
  { lat: -34.321526, lon: -57.233176 },
  { lat: -34.315362, lon: -57.233637 },
  { lat: -34.309232, lon: -57.234085 },
  { lat: -34.303068, lon: -57.234534 },
  { lat: -34.299523, lon: -57.232106 },
  { lat: -34.304008, lon: -57.232841 },
  { lat: -34.308282, lon: -57.234165 },
  { lat: -34.314446, lon: -57.233702 },
  { lat: -34.319274, lon: -57.238147 },
  { lat: -34.323284, lon: -57.243796 },
  { lat: -34.327193, lon: -57.24956 },
];

const haciaColonia: PuntoRecorrido[] = [
  { lat: -34.332395, lon: -57.255238 },
  { lat: -34.326553, lon: -57.297951 },
  { lat: -34.336905, lon: -57.339736 },
  { lat: -34.346802, lon: -57.382428 },
  { lat: -34.356234, lon: -57.425278 },
  { lat: -34.367374, lon: -57.467498 },
  { lat: -34.376262, lon: -57.510532 },
  { lat: -34.386872, lon: -57.552966 },
  { lat: -34.397893, lon: -57.595175 },
  { lat: -34.407758, lon: -57.637907 },
  { lat: -34.417958, lon: -57.680532 },
  { lat: -34.428152, lon: -57.723127 },
  { lat: -34.440257, lon: -57.765024 },
  { lat: -34.452683, lon: -57.806785 },
  { lat: -34.472155, lon: -57.842724 },
];

export const RECORRIDO_DEMO: readonly PuntoRecorrido[] = [
  ...haciaElDesvio,
  ...desvio,
  ...haciaColonia,
];
