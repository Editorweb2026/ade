# Portal de noticias — Eleventy

## 1. Probarlo en tu compu

1. Instalá Node.js (versión LTS) si no lo tenés: https://nodejs.org
2. Abrí una terminal en esta carpeta y corré:
   ```
   npm install
   npm start
   ```
3. Abrí `http://localhost:8080` en el navegador. Vas a ver la portada, "Últimas noticias", y las secciones Deportes y Política ya armadas con las 3 noticias de ejemplo.

## 2. Subirlo a GitHub

1. Creá un repositorio nuevo en GitHub (vacío, sin README).
2. Dentro de esta carpeta:
   ```
   git init
   git add .
   git commit -m "Primer commit del portal de noticias"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
   git push -u origin main
   ```

## 3. Conectarlo a Cloudflare Pages

En el panel de tu proyecto en Cloudflare Pages → **Settings → Builds & deployments**:

- Build command: `npx @11ty/eleventy`
- Build output directory: `_site`
- Root directory: `/` (o donde hayas puesto esta carpeta dentro de tu repo)

Guardá y volvé a desplegar. A partir de ahí, cada `git push` reconstruye el sitio solo.

## 4. Agregar una noticia nueva

Creá un archivo `.md` nuevo dentro de `noticias/`, copiando el formato de los archivos de ejemplo (título, fecha, categoría, imagen, resumen). Al hacer push, aparece sola en la sección que le corresponde según `categoria`, y en "Últimas noticias" si es reciente. Para que aparezca como la nota principal de portada, poné `destacada: true` (dejá solo una noticia con `true` a la vez).

## 5. Categorías nuevas

Si querés una categoría además de deportes/política (ej. `economia`), solo hace falta:
1. Usarla en el campo `categoria` de una noticia.
2. Copiar el bloque `{% if collections.porCategoria.X %} ... {% endif %}` en `index.njk` para esa categoría nueva.
3. (Opcional) agregarle un color propio en `css/style.css`, como está hecho para deportes y política.

## Próximo paso

Este es solo el sitio. Cuando quieras el panel para publicar noticias sin tocar Markdown a mano (Decap CMS), lo sumamos aparte — necesita un pequeño paso extra de autenticación con GitHub que conviene hacer una vez que esta base ya esté funcionando en tu repo.
