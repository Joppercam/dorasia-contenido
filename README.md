# Contenido de dorasia.cl

El sitio lee estos archivos cada 10 minutos.

- `articulos.json`: lista de artículos `{slug, tipo: "noticia"|"guia", titulo, bajada, fecha: "AAAA-MM-DD", cuerpo, serie?: id, series?: [{id, comentario}], fuentes: [{nombre, url}]}`.
  En `cuerpo`, los párrafos se separan con línea en blanco; `## ` es subtítulo y `- ` es lista.
- `sinopsis.json`: `{"12": "sinopsis de la serie 12", "12/1/3": "temporada 1, episodio 3"}`. Solo se usa cuando TMDB no trae texto.

Los ids de series están en `data/catalogo.json` del repositorio del sitio.

## Catálogo

`data/` se actualiza cada día desde TMDB con `scripts/tmdb.mjs` (GitHub Actions, secreto `TMDB_API_KEY`). Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.
Para pedir una serie que falte, agrega su nombre en `data/pedidas.txt`.
