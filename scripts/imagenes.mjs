// Todo lo relacionado con crear imágenes para las noticias automáticas.
// Usa la IA gratuita de Cloudflare (Workers AI, modelo FLUX.1 schnell).
import fs from "fs";
import path from "path";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const CF_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const CF_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;

export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Escribe en el registro cuántos segundos pasaron desde que arrancó, para ver dónde se pierde tiempo.
const INICIO = Date.now();
export function marca(texto) {
  console.log(`[${Math.round((Date.now() - INICIO) / 1000)}s] ${texto}`);
}

export function slugify(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

// ---------- Gemini (solo texto, que sí es gratis) ----------
// Si un modelo está saturado o no responde, se pasa enseguida al siguiente.
const MODELOS_TEXTO = ["gemini-3.6-flash", "gemini-flash-latest", "gemini-flash-lite-latest"];

export async function llamarGemini(prompt) {
  let ultimoError = "";

  for (let vuelta = 1; vuelta <= 2; vuelta++) {
    for (const modelo of MODELOS_TEXTO) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_API_KEY}`;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
          signal: AbortSignal.timeout(40000),
        });
        const crudo = await res.text();
        let data = null;
        try {
          data = JSON.parse(crudo);
        } catch {
          ultimoError = `${modelo}: respuesta no válida (status ${res.status})`;
        }

        if (data && res.ok) {
          const texto = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
          if (texto) return texto;
          ultimoError = `${modelo}: no devolvió texto`;
        } else if (data) {
          ultimoError = `${modelo}: ${res.status} ${JSON.stringify(data?.error?.message || data).slice(0, 160)}`;
        }
      } catch (err) {
        ultimoError = `${modelo}: ${err.message}`;
      }
      console.log(`Gemini no respondió (${ultimoError.slice(0, 150)}). Pruebo con el siguiente modelo...`);
    }
    if (vuelta < 2) {
      console.log("Ningún modelo respondió. Espero 20s y vuelvo a intentar...");
      await esperar(20000);
    }
  }
  throw new Error("Gemini no respondió con ningún modelo. Último error: " + ultimoError);
}

// ---------- Cómo describir la imagen ----------
export const INSTRUCCION_ESCENA = `PROMPT_IMAGEN: una sola línea EN INGLÉS que describa una fotografía editorial realista del LUGAR, MONUMENTO, OBJETOS o ESCENA relacionados con la noticia.
Reglas obligatorias:
- NUNCA escribas el nombre de una persona real ni describas su cara. Si hay gente, que sea una multitud anónima, siluetas o personas vistas de espaldas.
- Elegí lugares o símbolos reconocibles ligados a la noticia. Ejemplos: fútbol argentino -> "La Bombonera stadium packed with fans at night"; gobierno argentino -> "Casa Rosada presidential palace in Buenos Aires at dusk" o "Obelisco de Buenos Aires"; gobierno de Bolivia -> "Plaza Murillo and the government palace in La Paz"; justicia -> "courthouse steps and scales of justice"; economía -> "stock exchange trading floor"; policiales -> "police cars with flashing lights on a city street at night"; música o espectáculo -> "concert stage with lights and crowd silhouettes"; conflicto internacional -> "diplomatic summit hall with flags".
- Terminá siempre con: photorealistic, cinematic lighting, wide shot, no text.`;

// Si Gemini no armó la descripción, usamos una genérica según la categoría.
export const ESCENA_POR_CATEGORIA = {
  deportes: "a packed football stadium at night under floodlights, photorealistic, cinematic lighting, wide shot, no text",
  politica: "a government palace facade at dusk with flags, photorealistic, cinematic lighting, wide shot, no text",
  internacional: "a diplomatic summit hall with many national flags, photorealistic, cinematic lighting, wide shot, no text",
  entretenimiento: "a concert stage with colorful lights and crowd silhouettes, photorealistic, cinematic lighting, wide shot, no text",
  policiales: "police cars with flashing lights on a city street at night, photorealistic, cinematic lighting, wide shot, no text",
};

// ---------- Generar la imagen (Cloudflare Workers AI, gratis) ----------
export async function generarImagenIA(promptEscena) {
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) {
    console.log("IMAGEN IA: faltan los secretos CLOUDFLARE_ACCOUNT_ID y/o CLOUDFLARE_API_TOKEN en GitHub (Settings > Secrets and variables > Actions).");
    return null;
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
  const prompt = `${promptEscena}. Realistic editorial news photograph, no text, no watermark, no logos, no recognizable real person's face.`.slice(0, 1800);

  for (let intento = 1; intento <= 2; intento++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${CF_API_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, steps: 4 }),
        signal: AbortSignal.timeout(60000),
      });

      const tipo = res.headers.get("content-type") || "";
      if (res.ok && tipo.startsWith("image/")) {
        const buf = Buffer.from(await res.arrayBuffer());
        console.log("IMAGEN IA (Cloudflare FLUX): OK");
        return { base64: buf.toString("base64"), mime: tipo };
      }

      const crudo = await res.text();
      let data = null;
      try {
        data = JSON.parse(crudo);
      } catch {}
      const b64 = data?.result?.image || data?.image;
      if (res.ok && b64) {
        console.log("IMAGEN IA (Cloudflare FLUX): OK");
        return { base64: b64, mime: "image/jpeg" };
      }

      const detalle = JSON.stringify(data?.errors || data || crudo).slice(0, 300);
      console.log(`IMAGEN IA (Cloudflare FLUX): ERROR ${res.status} - ${detalle}`);
      if (res.status === 401 || res.status === 403) {
        console.log("IMAGEN IA: el token de Cloudflare no es válido o no tiene permiso de Workers AI.");
        return null;
      }
      if ((res.status === 429 || res.status >= 500) && intento < 2) {
        await esperar(10000 * intento);
        continue;
      }
      return null;
    } catch (err) {
      console.log(`IMAGEN IA (Cloudflare FLUX): falló la llamada - ${err.message}`);
      if (intento < 2) {
        await esperar(10000 * intento);
        continue;
      }
      return null;
    }
  }
  return null;
}

// Guarda la imagen en el repositorio, recortada en formato panorámico y comprimida.
export async function guardarImagenIA(imagen, slug) {
  const buffer = Buffer.from(imagen.base64, "base64");
  fs.mkdirSync("img/ia", { recursive: true });
  try {
    const sharp = (await import("sharp")).default;
    const ruta = `img/ia/${slug}.jpg`;
    await sharp(buffer).resize(1024, 576, { fit: "cover", position: "centre" }).jpeg({ quality: 78 }).toFile(ruta);
    return `/${ruta}`;
  } catch (err) {
    console.log("No pude comprimir la imagen, la guardo tal cual:", err.message);
    const ext = imagen.mime.includes("png") ? "png" : "jpg";
    const ruta = `img/ia/${slug}.${ext}`;
    fs.writeFileSync(ruta, buffer);
    return `/${ruta}`;
  }
}

// Crea y guarda la imagen de una noticia. Devuelve { ruta, credito } o null si no se pudo.
export async function crearImagenParaNoticia(promptEscena, slug) {
  if (!promptEscena) return null;
  const imagen = await generarImagenIA(promptEscena);
  if (!imagen) return null;
  const ruta = await guardarImagenIA(imagen, slug);
  return { ruta, credito: "Imagen creada con IA" };
}

// ---------- Reparar noticias automáticas que quedaron sin imagen ----------
function valor(txt, clave) {
  const m = txt.match(new RegExp(`^${clave}:\\s*(.*)$`, "m"));
  if (!m) return "";
  const v = m[1].trim();
  if (v.startsWith('"')) {
    try {
      return JSON.parse(v);
    } catch {}
  }
  return v.replace(/^["']|["']$/g, "");
}

export async function repararPendientes(max = 2) {
  const dir = "noticias";
  if (!fs.existsSync(dir)) return 0;

  const pendientes = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ f, ruta: path.join(dir, f), txt: fs.readFileSync(path.join(dir, f), "utf8") }))
    .filter(({ txt }) => /^imagen:\s*(?:""|'')?\s*$/m.test(txt) && txt.includes("*Fuente: ["))
    .sort((a, b) => String(valor(b.txt, "date")).localeCompare(String(valor(a.txt, "date"))));

  console.log(`Noticias automáticas sin imagen: ${pendientes.length}. Voy a reparar hasta ${max}.`);

  let hechas = 0;
  for (const p of pendientes) {
    if (hechas >= max) break;

    const titulo = valor(p.txt, "title");
    const resumen = valor(p.txt, "resumen");
    const categoria = valor(p.txt, "categoria");
    const cuerpo = p.txt.split(/^---\s*$/m).slice(2).join("---").slice(0, 600);

    let escena = "";
    try {
      const respuesta = await llamarGemini(
        `Sos editor de fotos de un portal de noticias. Para la siguiente noticia, indicá qué imagen ilustraría mejor el tema.\n\nTítulo: ${titulo}\nResumen: ${resumen}\nTexto: ${cuerpo}\n\nRespondé SOLO con la línea siguiente, sin nada más:\n${INSTRUCCION_ESCENA}`
      );
      const m = respuesta.match(/PROMPT_IMAGEN:\s*(.+)/);
      escena = (m ? m[1] : respuesta).trim().split("\n")[0];
    } catch (err) {
      console.log(`No pude pedirle la descripción a Gemini para "${titulo}":`, err.message);
    }
    if (!escena) escena = ESCENA_POR_CATEGORIA[categoria] || ESCENA_POR_CATEGORIA.politica;

    const slug = p.f.replace(/\.md$/, "");
    const resultado = await crearImagenParaNoticia(escena, slug);
    if (!resultado) {
      console.log("No se pudo generar la imagen; corto aquí para no gastar intentos. Se reintentará en la próxima corrida.");
      break;
    }

    let nuevo = p.txt.replace(/^imagen:\s*(?:""|'')?\s*$/m, `imagen: "${resultado.ruta}"`);
    if (!/^imagenCredito:/m.test(nuevo)) {
      nuevo = nuevo.replace(/^(imagen: .*)$/m, `$1\nimagenCredito: "${resultado.credito}"`);
    }
    fs.writeFileSync(p.ruta, nuevo);
    hechas++;
    console.log(`Imagen reparada: ${p.f}`);
  }
  return hechas;
}
