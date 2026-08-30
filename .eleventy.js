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

  // Todas las noticias, más nuevas primero
  eleventyConfig.addCollection("noticias", function (collectionApi) {
    return collectionApi
      .getFilteredByGlob("noticias/*.md")
      .sort((a, b) => b.date - a.date);
  });

  // Agrupadas por categoría: collections.porCategoria.deportes, .politica, etc.
  eleventyConfig.addCollection("porCategoria", function (collectionApi) {
    const items = collectionApi.getFilteredByGlob("noticias/*.md");
    const agrupadas = {};
    items.forEach((item) => {
      const cat = item.data.categoria;
      if (!cat) return;
      if (!agrupadas[cat]) agrupadas[cat] = [];
      agrupadas[cat].push(item);
    });
    Object.keys(agrupadas).forEach((cat) => {
      agrupadas[cat].sort((a, b) => b.date - a.date);
    });
    return agrupadas;
  });

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
    },
  };
};
