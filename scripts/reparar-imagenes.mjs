// Corrida manual: arregla de golpe las noticias automáticas que quedaron sin imagen.
import { repararPendientes } from "./imagenes.mjs";

const max = parseInt(process.env.MAX_REPARAR || "25", 10);
const hechas = await repararPendientes(max);
console.log(`Listo: ${hechas} noticias con imagen nueva.`);
