# Contenido de dorasia.cl

El sitio lee estos archivos cada 10 minutos.

- `articulos.json`: lista de artículos `{slug, tipo: "noticia"|"guia", titulo, bajada, fecha: "AAAA-MM-DD", cuerpo, serie?: id, series?: [{id, comentario}], fuentes: [{nombre, url}]}`.
  En `cuerpo`, los párrafos se separan con línea en blanco; `## ` es subtítulo y `- ` es lista.
- `sinopsis.json`: `{"12": "sinopsis de la serie 12", "12/1/3": "temporada 1, episodio 3"}`. Solo se usa cuando TMDB no trae texto.
- `titulos.json`: explicación del título de una serie coreana, para la lección de su ficha. Ver "Títulos explicados".

Los ids de series están en `data/catalogo.json` del repositorio del sitio.

## Títulos explicados

`titulos.json` es un objeto cuya clave es el id de la serie. Solo sirve para series coreanas (`pais` incluye `KR`). Ejemplo:

```json
{
  "101": {
    "titulo": "악의 꽃",
    "lectura": "agui kkot",
    "partes": [["악", "mal, maldad"], ["의", "de"], ["꽃", "flor"]],
    "explicacion": "Dice lo mismo que en español, pero en el orden inverso: primero el mal y después la flor.",
    "fuentes": [{ "nombre": "Wikipedia", "url": "https://…" }, { "nombre": "Diccionario del Instituto Nacional de la Lengua Coreana", "url": "https://…" }]
  }
}
```

- `titulo`: igual al campo `original` del catálogo.
- `lectura`: romanización revisada del coreano, sin hangul; 120 caracteres como máximo.
- `partes`: de 1 a 6 pares `[coreano, significado en español]`.
- `explicacion`: una o dos frases, 320 caracteres como máximo. Sin revelar la trama.
- `fuentes`: entre 2 y 6, con `https` y de al menos dos sitios distintos. El sitio no las muestra; quedan como respaldo.
- `expresiones` (opcional, hasta 3): `[coreano, lectura, significado, cuándo se usa]`.
- `preguntas` (opcional, hasta 3): `[pregunta, [3 opciones distintas], índice correcto 0 a 2, explicación, coreano para escuchar (opcional)]`.

Escribe solo lo que confirmen dos fuentes; ante la duda, no agregues la serie. No afirmes que lo revisó un profesor.

Antes de subir un cambio: `node scripts/titulos.mjs`. Debe decir `0 con problemas`. Con `--faltan` lista series populares o recientes sin título explicado.
Si una entrada no cumple, el sitio la ignora y esa ficha muestra solo la lección común.

## Catálogo

`data/` se actualiza cada día desde TMDB con `scripts/tmdb.mjs` (GitHub Actions, secreto `TMDB_API_KEY`). Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.
Para pedir una serie que falte, agrega su nombre en `data/pedidas.txt`.
