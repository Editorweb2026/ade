import Parser from "rss-parser";
import fs from "fs";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// La rotación: en este orden, dando la vuelta al llegar al final.
const FUENTES = [
  { id: "opinion-pais", categoria: "politica", nombre: "Opinión Bolivia", url: "https://www.opinion.com.bo/rss/pais/" },
  { id: "perfil-politica", categoria: "politica", nombre: "Perfil", url: "https://www.perfil.com/feed/politica" },
  { id: "perfil-deportes", categoria: "deportes", nombre: "Perfil", url: "https://www.perfil.com/feed/deportes" },
  { id: "opinion-mundo", categoria: "internacional", nombre: "Opinión Bolivia", url: "https://www.opinion.com.bo/rss/mundo/" },
  { id: "perfil-espectaculos", categoria: "entretenimiento", nombre: "Perfil", url: "https://www.perfil.com/feed/espectaculos" },
  { id: "opinion-policial", categoria: "policiales", nombre: "Opinión Bolivia", url: "https://www.opinion.com.bo/rss/policial/" },
];

const ESTADO_PATH = "scripts/estado.json";

function leerEstado() {
  if (!fs.existsSync(ESTADO_PATH)) return { ultimoIndice: -1, publicados: [] };
  try {
    const contenido = fs.readFileSync(ESTADO_PATH, "utf8").trim();
    if (!contenido) return { ultimoIndice: -1, publicados: [] };
    return JSON.parse(contenido);
  } catch (err) {
    console.log("No se pudo leer scripts/estado.json, empiezo de cero:", err.message);
    return { ultimoIndice: -1, publicados: [] };
  }
}

function guardarEstado(estado) {
  estado.publicados = estado.publicados.slice(-300); // no dejar crecer el archivo para siempre
  estado.imagenesUsadas = (estado.imagenesUsadas || []).slice(-300);
  fs.writeFileSync(ESTADO_PATH, JSON.stringify(estado, null, 2));
}

function slugify(texto) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

async function llamarGemini(prompt, intento = 1) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  const texto = await res.text();
  let data;
  try {
    data = JSON.parse(texto);
  } catch {
    if (intento < 4) {
      console.log(`Gemini devolvió algo raro (no JSON), reintentando en 15s (intento ${intento + 1} de 4)...`);
      await new Promise((r) => setTimeout(r, 15000));
      return llamarGemini(prompt, intento + 1);
    }
    throw new Error("Gemini devolvió una respuesta no válida varias veces seguidas.");
  }

  if (!res.ok) {
    const esSaturacion = data?.error?.status === "UNAVAILABLE" || res.status === 503;
    if (esSaturacion && intento < 4) {
      console.log(`Gemini saturado, reintentando en 15s (intento ${intento + 1} de 4)...`);
      await new Promise((r) => setTimeout(r, 15000));
      return llamarGemini(prompt, intento + 1);
    }
    throw new Error("Error de Gemini: " + JSON.stringify(data));
  }
  return data.candidates[0].content.parts[0].text.trim();
}

const MODELOS_IMAGEN = ["gemini-2.5-flash-image", "gemini-3.1-flash-image-preview"];

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Genera una imagen con IA. Devuelve { base64, mime, modelo } o null (y deja escrito el motivo en el registro).
async function generarImagenIA(promptImagen) {
  const texto = `Editorial news illustration, tasteful and neutral, no real recognizable people's faces, no text or watermarks in the image: ${promptImagen}`;

  for (const modelo of MODELOS_IMAGEN) {
    for (let intento = 1; intento <= 2; intento++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_API_KEY}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: texto }] }],
            generationConfig: { responseModalities: ["IMAGE"] },
          }),
        });
        const crudo = await res.text();
        let data;
        try {
          data = JSON.parse(crudo);
        } catch {
          console.log(`IMAGEN IA (${modelo}): la respuesta no era JSON (status ${res.status}).`);
          break;
        }

        if (!res.ok) {
          const msg = (data?.error?.message || crudo).slice(0, 300);
          console.log(`IMAGEN IA (${modelo}): ERROR ${res.status} - ${msg}`);
          if ((res.status === 429 || res.status === 403) ) {
            console.log("IMAGEN IA: esto suele significar que la cuenta/clave de Gemini no tiene habilitada la generación de imágenes (o se acabó la cuota). Revisá el plan en Google AI Studio.");
          }
          if ((res.status === 500 || res.status === 503) && intento < 2) {
            await esperar(10000);
            continue;
          }
          break; // probar con el siguiente modelo
        }

        const partes = data?.candidates?.[0]?.content?.parts || [];
        const parte = partes.find((p) => p.inlineData || p.inline_data);
        if (!parte) {
          const motivo =
            data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "la respuesta no trajo imagen";
          console.log(`IMAGEN IA (${modelo}): no devolvió imagen (${motivo}).`);
          break;
        }
        const d = parte.inlineData || parte.inline_data;
        console.log(`IMAGEN IA (${modelo}): OK`);
        return { base64: d.data, mime: d.mimeType || d.mime_type || "image/png", modelo };
      } catch (err) {
        console.log(`IMAGEN IA (${modelo}): falló la llamada - ${err.message}`);
        break;
      }
    }
  }
  return null;
}

// Guarda la imagen en el repo, achicada y comprimida (si "sharp" está disponible).
async function guardarImagenIA(imagen, slug) {
  const buffer = Buffer.from(imagen.base64, "base64");
  fs.mkdirSync("img/ia", { recursive: true });
  try {
    const sharp = (await import("sharp")).default;
    const ruta = `img/ia/${slug}.jpg`;
    await sharp(buffer).resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(ruta);
    return `/${ruta}`;
  } catch (err) {
    console.log("No pude comprimir la imagen, la guardo tal cual:", err.message);
    const ext = imagen.mime.includes("png") ? "png" : "jpg";
    const ruta = `img/ia/${slug}.${ext}`;
    fs.writeFileSync(ruta, buffer);
    return `/${ruta}`;
  }
}

// Respaldo: busca en Wikimedia Commons (vía Openverse), elige una AL AZAR entre varias y nunca repite una ya usada.
async function buscarImagen(consulta, usadas = []) {
  try {
    const params = new URLSearchParams({
      q: consulta,
      source: "wikimedia",
      license_type: "commercial",
      mature: "false",
      page_size: "30",
    });
    const url = `https://api.openverse.org/v1/images/?${params.toString()}`;
    const res = await fetch(url, { headers: { "User-Agent": "rtv-noticias-bot/1.0 (sitio de noticias)" } });
    const texto = await res.text();

    let data;
    try {
      data = JSON.parse(texto);
    } catch {
      console.log(`Openverse devolvió algo raro (no JSON) para "${consulta}", status ${res.status}`);
      return null;
    }
    if (!res.ok) {
      console.log(`Error de Openverse para "${consulta}":`, JSON.stringify(data));
      return null;
    }

    const candidatos = (data.results || []).filter((r) => r.url && !usadas.includes(r.url));
    if (candidatos.length === 0) {
      console.log(`Sin imágenes nuevas en Wikimedia para: "${consulta}"`);
      return null;
    }
    const item = candidatos[Math.floor(Math.random() * candidatos.length)];
    return { url: item.url, autor: item.creator || "Wikimedia Commons" };
  } catch (err) {
    console.log(`Fallo la búsqueda de imagen para "${consulta}":`, err.message);
    return null;
  }
}

async function main() {
  const estado = leerEstado();
  const indice = (estado.ultimoIndice + 1) % FUENTES.length;
  const fuente = FUENTES[indice];

  console.log("Fuente elegida:", fuente.id);

  const parser = new Parser();
  const feed = await parser.parseURL(fuente.url);

  const item = feed.items.find((it) => !estado.publicados.includes(it.link));
  if (!item) {
    console.log("No hay noticias nuevas todavía en esta fuente.");
    estado.ultimoIndice = indice;
    guardarEstado(estado);
    return;
  }

  try {
    const tituloOriginal = item.title || "";
    const textoOriginal = (item.contentSnippet || item.content || "").slice(0, 4000);

    const prompt = `Sos redactor de un portal de noticias. Te paso el título y el resumen de una noticia real publicada por ${fuente.nombre}. Reescribila completamente con tus propias palabras, en español neutro, sin copiar frases textuales del original.

Respondé EXACTAMENTE con este formato, sin texto extra antes ni después:

TITULO: (un título propio, distinto al original, sobre el mismo hecho)
RESUMEN: (una sola línea, máximo 30 palabras)
PALABRAS_IMAGEN: 2-3 palabras clave en inglés sobre el tema general (para un respaldo de búsqueda, ej: "soccer stadium")
PROMPT_IMAGEN: una descripción en inglés, de una sola línea, para generar una ilustración editorial relacionada al tema de la noticia. Nunca describas la cara ni el cuerpo de una persona real específica ni uses su nombre en esta descripción — describí el lugar, el objeto, o la escena en general (ej: para una noticia sobre un jugador lesionado: "a soccer player's leg injury on the field, dramatic stadium lighting, editorial illustration style" en vez de nombrarlo).
CUERPO: (3 a 5 párrafos separados por saltos de línea dobles)

Noticia original:
Título: ${tituloOriginal}
Texto: ${textoOriginal}`;

    const respuesta = await llamarGemini(prompt);

    const tituloMatch = respuesta.match(/TITULO:\s*(.+)/);
    const resumenMatch = respuesta.match(/RESUMEN:\s*(.+)/);
    const palabrasImagenMatch = respuesta.match(/PALABRAS_IMAGEN:\s*(.+)/);
    const promptImagenMatch = respuesta.match(/PROMPT_IMAGEN:\s*(.+)/);
    const cuerpoMatch = respuesta.match(/CUERPO:\s*([\s\S]+)/);

    const titulo = (tituloMatch ? tituloMatch[1] : tituloOriginal).trim();
    const resumen = (resumenMatch ? resumenMatch[1] : "").trim();
    const palabrasImagen = (palabrasImagenMatch ? palabrasImagenMatch[1] : "").trim();
    const promptImagen = (promptImagenMatch ? promptImagenMatch[1] : "").trim();
    const cuerpo = (cuerpoMatch ? cuerpoMatch[1] : respuesta).trim();

    const categoriaEnIngles = {
      deportes: "sports",
      politica: "politics",
      internacional: "world news",
      entretenimiento: "entertainment",
      policiales: "police",
    };

    const fecha = new Date().toISOString();
    const slug = `${slugify(titulo)}-${Date.now().toString().slice(-5)}`;

    let rutaImagen = "";
    let creditoImagen = "";

    // Si la IA de texto no armó la descripción de la imagen, usamos una genérica según la categoría.
    const promptFinal =
      promptImagen ||
      `a general editorial illustration about ${categoriaEnIngles[fuente.categoria] || "the news"}, no people`;

    const imagenIA = await generarImagenIA(promptFinal);
    if (imagenIA) {
      rutaImagen = await guardarImagenIA(imagenIA, slug);
      creditoImagen = "Imagen creada con IA";
      console.log("Imagen guardada:", rutaImagen);
    } else {
      console.log("RESPALDO: la IA no pudo generar la imagen, busco una en Wikimedia (sin repetir las ya usadas)...");
      const usadas = estado.imagenesUsadas || [];
      let imagen = null;
      if (palabrasImagen) imagen = await buscarImagen(palabrasImagen, usadas);
      if (!imagen) imagen = await buscarImagen(categoriaEnIngles[fuente.categoria] || fuente.categoria, usadas);
      if (!imagen) imagen = await buscarImagen("news", usadas);
      if (imagen) {
        rutaImagen = imagen.url;
        creditoImagen = `Wikimedia Commons / ${imagen.autor}`;
        estado.imagenesUsadas = [...usadas, imagen.url];
      }
      console.log("Imagen de respaldo:", rutaImagen || "NINGUNA");
    }

    const lineasFrontmatter = [
      "---",
      `title: "${titulo.replace(/"/g, '\\"')}"`,
      `date: "${fecha}"`,
      `categoria: ${fuente.categoria}`,
      `imagen: "${rutaImagen}"`,
    ];
    if (creditoImagen) {
      lineasFrontmatter.push(`imagenCredito: "${creditoImagen.replace(/"/g, "'")}"`);
    }
    lineasFrontmatter.push(`resumen: "${resumen.replace(/"/g, '\\"')}"`, "---", "");

    const cuerpoFinal = `${cuerpo}\n\n---\n\n*Fuente: [${fuente.nombre}](${item.link})*`;

    fs.mkdirSync("noticias", { recursive: true });
    fs.writeFileSync(`noticias/${slug}.md`, lineasFrontmatter.join("\n") + cuerpoFinal + "\n");

    estado.publicados.push(item.link);
    console.log("Noticia creada:", slug);
  } catch (err) {
    console.log("No se pudo generar la noticia esta vez (se prueba con otra fuente en la próxima corrida):", err.message);
  }

  // Esto se guarda siempre, haya salido bien o mal, para que la próxima corrida
  // avance a la fuente siguiente en vez de quedarse trabada repitiendo la misma.
  estado.ultimoIndice = indice;
  guardarEstado(estado);
}

main().catch((err) => {
  console.error("Error inesperado:", err);
});
