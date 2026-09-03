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

async function buscarImagen(consulta, soloWikimedia = true) {
  try {
    const params = new URLSearchParams({
      q: consulta,
      license_type: "commercial",
      mature: "false",
      page_size: "6",
    });
    if (soloWikimedia) params.set("source", "wikimedia");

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
    if (!data.results || data.results.length === 0) {
      console.log(`Sin resultados en Openverse para: "${consulta}" (solo Wikimedia: ${soloWikimedia})`);
      return null;
    }

    const item = data.results[0];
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
PALABRAS_IMAGEN: el nombre propio más importante de la noticia (una persona, un país, o una institución conocida), tal como se lo encontraría en Wikimedia Commons. Preferí siempre un nombre propio reconocible antes que una descripción genérica. Ejemplos: "Donald Trump", "Javier Milei", "Evo Morales", "Cristina Kirchner", "Bolivia flag", "United Nations". Si de verdad no hay ninguna persona o lugar identificable en la noticia, usá 2-3 palabras genéricas en inglés en su lugar.
CUERPO: (3 a 5 párrafos separados por saltos de línea dobles)

Noticia original:
Título: ${tituloOriginal}
Texto: ${textoOriginal}`;

    const respuesta = await llamarGemini(prompt);

    const tituloMatch = respuesta.match(/TITULO:\s*(.+)/);
    const resumenMatch = respuesta.match(/RESUMEN:\s*(.+)/);
    const palabrasImagenMatch = respuesta.match(/PALABRAS_IMAGEN:\s*(.+)/);
    const cuerpoMatch = respuesta.match(/CUERPO:\s*([\s\S]+)/);

    const titulo = (tituloMatch ? tituloMatch[1] : tituloOriginal).trim();
    const resumen = (resumenMatch ? resumenMatch[1] : "").trim();
    const palabrasImagen = (palabrasImagenMatch ? palabrasImagenMatch[1] : "").trim();
    const cuerpo = (cuerpoMatch ? cuerpoMatch[1] : respuesta).trim();

    const categoriaEnIngles = {
      deportes: "sports",
      politica: "politics",
      internacional: "world news",
      entretenimiento: "entertainment",
      policiales: "police",
    };

    let imagen = null;
    if (palabrasImagen) imagen = await buscarImagen(palabrasImagen, true);
    if (!imagen) imagen = await buscarImagen(categoriaEnIngles[fuente.categoria] || fuente.categoria, true);
    if (!imagen) imagen = await buscarImagen("news", true);

    console.log("Palabras usadas para la foto:", palabrasImagen || "(respaldo)");
    console.log("Imagen encontrada:", imagen ? imagen.url : "NINGUNA");

    const fecha = new Date().toISOString();
    const slug = `${slugify(titulo)}-${Date.now().toString().slice(-5)}`;

    const lineasFrontmatter = [
      "---",
      `title: "${titulo.replace(/"/g, '\\"')}"`,
      `date: "${fecha}"`,
      `categoria: ${fuente.categoria}`,
      `imagen: "${imagen ? imagen.url : ""}"`,
    ];
    if (imagen) {
      lineasFrontmatter.push(`imagenCredito: "Wikimedia Commons / ${imagen.autor.replace(/"/g, "'")}"`);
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
