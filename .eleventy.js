module.exports = function (eleventyConfig) {
  // ORDEN DE LAS CATEGORÍAS: para cambiar el orden en que aparecen (menú, /noticias/, /categorias/),
  // simplemente reordená estas palabras. Una categoría que no esté en esta lista aparece al final,
  // ordenada alfabéticamente.
  const ORDEN_CATEGORIAS = ["deportes", "internacional", "politica", "policiales", "entretenimiento"];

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

  // Convierte una categoría (texto suelto o lista) siempre en lista, para poder recorrerla igual en las plantillas
  eleventyConfig.addFilter("comoLista", (valor) => {
    if (!valor) return [];
    return Array.isArray(valor) ? valor : [valor];
  });

  function categoriasDe(item) {
    const cat = item.data.categoria;
    if (!cat) return [];
    return Array.isArray(cat) ? cat : [cat];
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

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
    },
  };
};
