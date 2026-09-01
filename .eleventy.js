module.exports = function (eleventyConfig) {
  // Copia tal cual las carpetas de estilos e imágenes al sitio final
  eleventyConfig.addPassthroughCopy("css");
  eleventyConfig.addPassthroughCopy("img");
  eleventyConfig.addPassthroughCopy("admin");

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

  // Lo mismo, pero como lista [{ nombre, noticias }], para recorrer en orden
  // y para generar una página por categoría automáticamente (pagination).
  eleventyConfig.addCollection("categoriasLista", function (collectionApi) {
    const agrupadas = agruparPorCategoria(collectionApi.getFilteredByGlob("noticias/*.md"));
    return Object.keys(agrupadas)
      .sort()
      .map((nombre) => ({ nombre, noticias: agrupadas[nombre] }));
  });

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
    },
  };
};
