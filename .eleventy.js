module.exports = function (eleventyConfig) {
  // ORDEN DE LAS CATEGORÍAS: para cambiar el orden en que aparecen (menú, /noticias/, /categorias/),
  // simplemente reordená estas palabras. Una categoría que no esté en esta lista aparece al final,
  // ordenada alfabéticamente.
  const ORDEN_CATEGORIAS = ["deportes", "internacional", "politica", "policiales", "entretenimiento"];

  // Iguala cómo se escribe una categoría: "Policiales", "policiales " y "policíales" son la misma.
  // Así una noticia escrita a mano con otra mayúscula no crea una categoría duplicada.
  function normalizarCategoria(c) {
    return String(c)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, "-");
  }

  // Copia tal cual las carpetas de estilos e imágenes al sitio final
  eleventyConfig.addPassthroughCopy("css");
  eleventyConfig.addPassthroughCopy("img");
  eleventyConfig.addPassthroughCopy("admin");
  eleventyConfig.addPassthroughCopy("robots.txt");
  eleventyConfig.addPassthroughCopy("ads.txt");

  // Formatea una fecha ISO a "29 de agosto de 2026"
  eleventyConfig.addFilter("fecha", (date) => {
    return new Date(date).toLocaleDateString("es-BO", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  });

  // Corta un texto largo a N palabras y le agrega "…"
  eleventyConfig.addFilter("truncar", (texto, palabras = 25) => {
    if (!texto) return "";
    const partes = texto.trim().split(/\s+/);
    if (partes.length <= palabras) return texto;
    return partes.slice(0, palabras).join(" ") + "…";
  });

  // Si una noticia no tiene imagen, se muestra la imagen de marca en vez de un hueco vacío.
  eleventyConfig.addFilter("conImagen", (url) => url || "/img/default.svg");

  // Pide a Wikimedia una miniatura del tamaño justo en vez de la foto original (que puede pesar varios MB).
  // Wikimedia solo acepta ciertos anchos: 250, 330, 500, 960, 1280, 1920. Las fotos propias (/img/...) quedan igual.
  const PASOS_WIKIMEDIA = [250, 330, 500, 960, 1280, 1920];
  eleventyConfig.addFilter("miniatura", (url, ancho = 500) => {
    if (!url) return "";
    const m = url.match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/([a-z]+)\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+)$/i);
    if (!m) return url;
    const [, proyecto, ruta, nombre] = m;
    if (!/\.(jpe?g|png)$/i.test(nombre)) return url;
    const paso = PASOS_WIKIMEDIA.find((n) => n >= ancho) || 1280;
    return `https://upload.wikimedia.org/wikipedia/${proyecto}/thumb/${ruta}/${nombre}/${paso}px-${nombre}`;
  });

  // Convierte una categoría (texto suelto o lista) siempre en lista, para poder recorrerla igual en las plantillas
  eleventyConfig.addFilter("comoLista", (valor) => {
    if (!valor) return [];
    const lista = Array.isArray(valor) ? valor : [valor];
    return [...new Set(lista.map(normalizarCategoria).filter(Boolean))];
  });

  function categoriasDe(item) {
    const cat = item.data.categoria;
    if (!cat) return [];
    const lista = Array.isArray(cat) ? cat : [cat];
    return [...new Set(lista.map(normalizarCategoria).filter(Boolean))];
  }

  function agruparPorCategoria(items) {
    const agrupadas = {};
    items.forEach((item) => {
      categoriasDe(item).forEach((cat) => {
        if (!agrupadas[cat]) agrupadas[cat] = [];
        agrupadas[cat].push(item);
      });
    });
    Object.keys(agrupadas).forEach((cat) => {
      agrupadas[cat].sort((a, b) => b.date - a.date);
    });
    return agrupadas;
  }

  // Todas las noticias, más nuevas primero
  eleventyConfig.addCollection("noticias", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("noticias/*.md")
      .sort((a, b) => b.date - a.date);
  });

  // Agrupadas por categoría: collections.porCategoria.deportes, .politica, etc.
  // Si una noticia tiene varias categorías, aparece en cada una de ellas.
  eleventyConfig.addCollection("porCategoria", function (collectionApi) {
    return agruparPorCategoria(collectionApi.getFilteredByGlob("noticias/*.md"));
  });

  // Lo mismo, pero como lista [{ nombre, noticias }], en el orden de ORDEN_CATEGORIAS
  // (las que no estén en esa lista van al final, alfabéticamente).
  eleventyConfig.addCollection("categoriasLista", function (collectionApi) {
    const agrupadas = agruparPorCategoria(collectionApi.getFilteredByGlob("noticias/*.md"));
    const nombres = Object.keys(agrupadas);
    nombres.sort((a, b) => {
      const posA = ORDEN_CATEGORIAS.indexOf(a);
      const posB = ORDEN_CATEGORIAS.indexOf(b);
      if (posA === -1 && posB === -1) return a.localeCompare(b);
      if (posA === -1) return 1;
      if (posB === -1) return -1;
      return posA - posB;
    });
    return nombres.map((nombre) => ({ nombre, noticias: agrupadas[nombre] }));
  });

  // Qué noticia va en cada lugar del recuadro de la portada:
  //  - centro: las 3 últimas publicadas, de cualquier categoría
  //  - izq: las 2 últimas de deportes, der: las 2 últimas de entretenimiento
  // Las columnas de los costados saltean las que ya salen en el centro, para no repetir.
  eleventyConfig.addCollection("portada", function (collectionApi) {
    const todas = collectionApi.getFilteredByGlob("noticias/*.md").sort((a, b) => b.date - a.date);
    const centro = todas.slice(0, 3);
    const usadas = new Set(centro.map((n) => n.url));
    const deLaCategoria = (cat) =>
      todas.filter((n) => categoriasDe(n).includes(cat) && !usadas.has(n.url)).slice(0, 2);
    return { centro, izq: deLaCategoria("deportes"), der: deLaCategoria("entretenimiento") };
  });

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
    },
  };
};
