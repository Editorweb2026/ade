// Devuelve clima y cotizaciones del dólar para la franja azul del sitio.
// Los datos salen de fuentes públicas y se guardan 10 minutos para no pedirlos en cada visita.

const UA = "canalrtv.com/1.0 (+https://canalrtv.com)";

const CIUDADES = [
  { nombre: "Santa Cruz", lat: -17.7833, lon: -63.1821 },
  { nombre: "Santiago", lat: -33.4489, lon: -70.6693 },
  { nombre: "Buenos Aires", lat: -34.6037, lon: -58.3816 },
];

function iconoClima(simbolo = "") {
  const noche = simbolo.endsWith("_night");
  const c = simbolo.replace(/_(day|night|polartwilight)$/, "");
  if (c.includes("thunder")) return "⛈️";
  if (c.includes("snow") || c.includes("sleet")) return "🌨️";
  if (c.includes("rain") || c.includes("drizzle")) return "🌧️";
  if (c.includes("fog")) return "🌫️";
  if (c === "clearsky" || c === "fair") return noche ? "🌙" : "☀️";
  if (c === "partlycloudy") return noche ? "☁️" : "⛅";
  if (c === "cloudy") return "☁️";
  return "🌡️";
}

async function pedirJSON(url) {
  // Si una fuente tarda más de 4 segundos, se descarta para no hacer esperar a nadie.
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`${url} respondió ${res.status}`);
  return res.json();
}

async function climaCiudad(c) {
  const data = await pedirJSON(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${c.lat}&lon=${c.lon}`
  );
  const ahora = data.properties.timeseries[0].data;
  return {
    nombre: c.nombre,
    temp: ahora.instant.details.air_temperature,
    icono: iconoClima(ahora.next_1_hours?.summary?.symbol_code),
  };
}

async function clima() {
  const resultados = await Promise.allSettled(CIUDADES.map(climaCiudad));
  return resultados.filter((r) => r.status === "fulfilled").map((r) => r.value);
}

function limpiar(x) {
  if (!x) return null;
  const compra = Number(x.compra);
  const venta = Number(x.venta);
  if (!isFinite(compra) || !isFinite(venta) || (compra === 0 && venta === 0)) return null;
  return { compra, venta };
}

async function dolar() {
  const [bo, ar, cl] = await Promise.allSettled([
    pedirJSON("https://bo.dolarapi.com/v1/dolares/oficial"), // Banco Central de Bolivia
    pedirJSON("https://dolarapi.com/v1/dolares/oficial"), // Argentina (oficial)
    pedirJSON("https://cl.dolarapi.com/v1/cotizaciones/usd"), // Chile
  ]);
  return {
    bolivia: bo.status === "fulfilled" ? limpiar(bo.value) : null,
    argentina: ar.status === "fulfilled" ? limpiar(ar.value) : null,
    chile: cl.status === "fulfilled" ? limpiar(Array.isArray(cl.value) ? cl.value[0] : cl.value) : null,
  };
}

export async function onRequestGet(context) {
  const cache = caches.default;
  const clave = new Request(new URL(context.request.url).origin + "/api/ticker");

  const guardada = await cache.match(clave);
  if (guardada) return guardada;

  const [c, d] = await Promise.all([clima(), dolar()]);
  const respuesta = new Response(
    JSON.stringify({ actualizado: new Date().toISOString(), clima: c, dolar: d }),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=600",
      },
    }
  );

  context.waitUntil(cache.put(clave, respuesta.clone()));
  return respuesta;
}
