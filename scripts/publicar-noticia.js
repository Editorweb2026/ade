import Parser from "rss-parser";
import fs from "fs";
import {
  llamarGemini,
  slugify,
  INSTRUCCION_ESCENA,
  ESCENA_POR_CATEGORIA,
  crearImagenParaNoticia,
  repararPendientes,
} from "./imagenes.mjs";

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
  } else {
    try {
      const tituloOriginal = item.title || "";
      const textoOriginal = (item.contentSnippet || item.content || "").slice(0, 4000);

      const prompt = `Sos redactor de un portal de noticias. Te paso el título y el resumen de una noticia real publicada por ${fuente.nombre}. Reescribila completamente con tus propias palabras, en español neutro, sin copiar frases textuales del original.

Respondé EXACTAMENTE con este formato, sin texto extra antes ni después:

TITULO: (un título propio, distinto al original, sobre el mismo hecho)
RESUMEN: (una sola línea, máximo 30 palabras)
${INSTRUCCION_ESCENA}
CUERPO: (3 a 5 párrafos separados por saltos de línea dobles)

Noticia original:
Título: ${tituloOriginal}
Texto: ${textoOriginal}`;

      const respuesta = await llamarGemini(prompt);

      const tituloMatch = respuesta.match(/TITULO:\s*(.+)/);
      const resumenMatch = respuesta.match(/RESUMEN:\s*(.+)/);
      const escenaMatch = respuesta.match(/PROMPT_IMAGEN:\s*(.+)/);
      const cuerpoMatch = respuesta.match(/CUERPO:\s*([\s\S]+)/);

      const titulo = (tituloMatch ? tituloMatch[1] : tituloOriginal).trim();
      const resumen = (resumenMatch ? resumenMatch[1] : "").trim();
      const escena = (escenaMatch ? escenaMatch[1].trim() : "") || ESCENA_POR_CATEGORIA[fuente.categoria];
      const cuerpo = (cuerpoMatch ? cuerpoMatch[1] : respuesta).trim();

      const fecha = new Date().toISOString();
      const slug = `${slugify(titulo)}-${Date.now().toString().slice(-5)}`;

      console.log("Escena para la imagen:", escena);
      const imagen = await crearImagenParaNoticia(escena, slug);
      if (!imagen) {
        console.log("OJO: esta noticia se publica SIN imagen propia (se mostrará la imagen de marca) y se repara en una corrida futura.");
      }

      const lineasFrontmatter = [
        "---",
        `title: "${titulo.replace(/"/g, '\\"')}"`,
        `date: "${fecha}"`,
        `categoria: ${fuente.categoria}`,
        `imagen: "${imagen ? imagen.ruta : ""}"`,
      ];
      if (imagen) lineasFrontmatter.push(`imagenCredito: "${imagen.credito}"`);
      lineasFrontmatter.push(`resumen: "${resumen.replace(/"/g, '\\"')}"`, "---", "");

      const cuerpoFinal = `${cuerpo}\n\n---\n\n*Fuente: [${fuente.nombre}](${item.link})*`;

      fs.mkdirSync("noticias", { recursive: true });
      fs.writeFileSync(`noticias/${slug}.md`, lineasFrontmatter.join("\n") + cuerpoFinal + "\n");

      estado.publicados.push(item.link);
      console.log("Noticia creada:", slug);
    } catch (err) {
      console.log("No se pudo generar la noticia esta vez (se prueba con otra fuente en la próxima corrida):", err.message);
    }
  }

  // Esto se guarda siempre, haya salido bien o mal, para que la próxima corrida
  // avance a la fuente siguiente en vez de quedarse trabada repitiendo la misma.
  estado.ultimoIndice = indice;
  guardarEstado(estado);

  // De paso, arregla de a poco las noticias viejas que quedaron sin imagen.
  try {
    await repararPendientes(2);
  } catch (err) {
    console.log("No se pudieron reparar imágenes pendientes:", err.message);
  }
}

main().catch((err) => {
  console.error("Error inesperado:", err);
});
