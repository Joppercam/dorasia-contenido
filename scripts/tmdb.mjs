// Actualiza el catálogo desde TMDB: episodios, datos de cada serie y series nuevas.
// Se ejecuta en GitHub Actions con el secreto TMDB_API_KEY.
import fs from 'node:fs';

const CLAVE = (process.env.TMDB_API_KEY || '').trim();
if (!CLAVE) { console.error('Falta el secreto TMDB_API_KEY en GitHub.'); process.exit(1); }
const BASE = process.env.TMDB_BASE || 'https://api.themoviedb.org/3';
const GENEROS = { 10759: 'Acción y aventura', 16: 'Animación', 35: 'Comedia', 80: 'Crimen', 99: 'Documental', 18: 'Drama', 10751: 'Familia',
  10762: 'Infantil', 9648: 'Misterio', 10763: 'Noticias', 10764: 'Reality', 10765: 'Ciencia ficción y fantasía', 10766: 'Telenovela',
  10767: 'Conversación', 10768: 'Guerra y política', 37: 'Western' };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function tmdb(ruta, params = {}, intento = 1) {
  const url = new URL(BASE + ruta);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const largo = CLAVE.length > 40; // el "token de lectura" va en la cabecera; la clave corta, en la dirección
  if (!largo) url.searchParams.set('api_key', CLAVE);
  await espera(40);
  const r = await fetch(url, { headers: largo ? { Authorization: `Bearer ${CLAVE}` } : {} });
  if (r.status === 404) return null;
  if (r.status === 401) { console.error('TMDB rechazó la clave. Revisa el secreto TMDB_API_KEY.'); process.exit(1); }
  if (!r.ok) {
    if (intento < 4) { await espera(2000 * intento); return tmdb(ruta, params, intento + 1); }
    throw new Error(`TMDB ${r.status} en ${ruta}`);
  }
  return r.json();
}

const slugify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').normalize('NFC');
const latino = (s) => !!s && /^[\p{Script=Latin}\p{P}\p{N}\s]+$/u.test(s);
const generico = (n) => !n || /^(episodio|episode|capítulo)\s*\d+$/i.test(n);

const datos = JSON.parse(fs.readFileSync('data/catalogo.json'));
const porTmdb = new Map(datos.series.map((s) => [s.tmdb, s]));
const personas = new Map(datos.personas.map((p) => [p.tmdb, p]));
const slugs = new Set(datos.series.map((s) => s.slug));
let idSerie = Math.max(...datos.series.map((s) => s.id));
let idPersona = Math.max(...datos.personas.map((p) => p.id));
fs.mkdirSync('data/episodios', { recursive: true });

async function persona(c) {
  if (personas.has(c.id)) return personas.get(c.id);
  const d = await tmdb(`/person/${c.id}`, { language: 'es-MX' });
  if (!d || d.adult) return null;
  const nombre = [d.name, ...(d.also_known_as || [])].find(latino) || d.name;
  const p = { id: ++idPersona, tmdb: c.id, nombre, original: d.name !== nombre ? d.name : null, biografia: d.biography || '', genero: d.gender || 0,
    alias: (d.also_known_as || []).filter(latino).slice(0, 4), nacimiento: d.birthday || null, fallecimiento: d.deathday || null,
    lugar: d.place_of_birth || null, foto: d.profile_path, popularidad: d.popularity || 0 };
  personas.set(c.id, p); datos.personas.push(p);
  return p;
}

async function episodios(s, temporadas) {
  const todos = [], detalle = [];
  for (const t of temporadas.filter((x) => x.season_number > 0)) {
    const ruta = `/tv/${s.tmdb}/season/${t.season_number}`;
    const mx = await tmdb(ruta, { language: 'es-MX' });
    if (!mx) continue;
    const faltan = mx.episodes.some((e) => !e.overview || generico(e.name));
    const es = faltan ? await tmdb(ruta, { language: 'es-ES' }) : null;
    detalle.push({ numero: t.season_number, nombre: mx.name, fecha: mx.air_date, capitulos: mx.episodes.length, nota: mx.vote_average || 0,
      resumen: mx.overview || '', poster: mx.poster_path });
    for (const e of mx.episodes) {
      const otro = es?.episodes.find((x) => x.episode_number === e.episode_number);
      todos.push({ t: t.season_number, n: e.episode_number, nombre: generico(e.name) && !generico(otro?.name) ? otro.name : e.name,
        resumen: e.overview || otro?.overview || '', fecha: e.air_date || null, minutos: e.runtime || null, nota: e.vote_average || 0, imagen: e.still_path });
    }
  }
  return { todos, detalle };
}

async function actualizar(s, d) {
  Object.assign(s, { estado: d.status, temporadas: d.number_of_seasons, episodios: d.number_of_episodes, nota: d.vote_average || 0,
    votos: d.vote_count || 0, popularidad: d.popularity || 0, poster: d.poster_path || s.poster, fondo: d.backdrop_path || s.fondo });
  if (!s.resumen && d.overview) s.resumen = d.overview;
  const { todos, detalle } = await episodios(s, d.seasons || []);
  if (detalle.length) s.detalle = detalle;
  if (todos.length) fs.writeFileSync(`data/episodios/${s.id}.json`, JSON.stringify(todos));
}

async function agregar(id, obligatoria = false) {
  if (porTmdb.has(id)) return false;
  const d = await tmdb(`/tv/${id}`, { language: 'es-MX', append_to_response: 'credits' });
  if (!d || d.adult || !d.poster_path || (!obligatoria && !d.overview)) return false;
  const titulo = latino(d.name) ? d.name : (await tmdb(`/tv/${id}`, { language: 'en-US' }))?.name || d.name;
  let slug = slugify(titulo) || `serie-${id}`;
  if (slugs.has(slug)) slug = `${slug}-${idSerie + 1}`;
  const reparto = [];
  for (const c of (d.credits?.cast || []).slice(0, 14)) {
    const p = await persona(c);
    if (p) reparto.push([p.id, c.character || '']);
  }
  const s = { id: ++idSerie, tmdb: id, slug, titulo, original: d.original_name !== titulo ? d.original_name : null, resumen: d.overview || '',
    estreno: d.first_air_date || null, pais: (d.origin_country || []).join(',') || 'KR', destacado: 0, tendencia: 0, idioma: d.original_language,
    trailer: null, cadenas: (d.networks || []).map((n) => n.name), generos: (d.genres || []).map((g) => GENEROS[g.id] || g.name),
    reparto, etiquetas: [], detalle: [], musica: [] };
  slugs.add(slug); porTmdb.set(id, s); datos.series.push(s);
  await actualizar(s, d);
  console.log('Nueva:', titulo);
  return true;
}

// 1. Series pedidas por nombre (una por línea en data/pedidas.txt).
const pedidas = fs.existsSync('data/pedidas.txt') ? fs.readFileSync('data/pedidas.txt', 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : [];
for (const nombre of pedidas) {
  const r = await tmdb('/search/tv', { query: nombre, language: 'es-MX' });
  const hallada = r?.results.find((x) => x.origin_country?.includes('KR'));
  if (hallada) await agregar(hallada.id, true); else console.log('No encontrada:', nombre);
}

// 2. Series coreanas populares y estrenos recientes que aún no están.
const hoy = new Date().toISOString().slice(0, 10);
const desde = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
for (const filtro of [{}, { 'first_air_date.gte': desde, 'first_air_date.lte': hoy }]) {
  for (let pagina = 1; pagina <= 4; pagina++) {
    const r = await tmdb('/discover/tv', { with_origin_country: 'KR', with_genres: 18, sort_by: 'popularity.desc', language: 'es-MX', page: pagina, ...filtro });
    for (const x of r?.results || []) await agregar(x.id);
  }
}

// 3. Datos y episodios de las series que ya están: todas la primera vez; después, las que siguen en emisión.
let n = 0;
for (const s of datos.series) {
  if (!s.tmdb) continue;
  const tiene = fs.existsSync(`data/episodios/${s.id}.json`);
  // Las terminadas o canceladas solo se revisan los domingos.
  if (tiene && ['Ended', 'Canceled'].includes(s.estado) && !process.env.TODO) continue;
  const d = await tmdb(`/tv/${s.tmdb}`, { language: 'es-MX' });
  if (d) await actualizar(s, d);
  if (++n % 50 === 0) console.log(`${n} series revisadas`);
}

// 4. Próximos estrenos coreanos.
const proximos = [];
for (let pagina = 1; pagina <= 3; pagina++) {
  const r = await tmdb('/discover/tv', { with_origin_country: 'KR', with_genres: 18, 'first_air_date.gte': hoy, sort_by: 'popularity.desc', language: 'es-MX', page: pagina });
  for (const x of r?.results || []) {
    if (!x.first_air_date || !(x.poster_path || x.backdrop_path)) continue;
    const titulo = latino(x.name) ? x.name : (await tmdb(`/tv/${x.id}`, { language: 'en-US' }))?.name || x.name;
    proximos.push({ titulo, original: x.original_name, resumen: x.overview || '', fecha: x.first_air_date, imagen: x.poster_path || x.backdrop_path });
  }
}
if (proximos.length) datos.estrenos = proximos;

// 5. Dónde se puede ver cada serie en Chile (datos de JustWatch entregados por TMDB). Se revisan todas a diario.
const PLATAFORMAS = [[/netflix/i, 'netflix', 'Netflix'], [/disney/i, 'disney-plus', 'Disney+'], [/amazon|prime video/i, 'prime-video', 'Prime Video'],
  [/viki/i, 'viki', 'Viki'], [/^(hbo )?max\b/i, 'max', 'HBO Max'], [/apple tv/i, 'apple-tv', 'Apple TV+'], [/paramount/i, 'paramount-plus', 'Paramount+'],
  [/crunchyroll/i, 'crunchyroll', 'Crunchyroll']];
// Países de habla hispana y Estados Unidos. Una sola consulta por serie trae todos.
const PAISES = ['CL', 'MX', 'PE', 'AR', 'CO', 'ES', 'US', 'BO', 'CR', 'DO', 'EC', 'GT', 'HN', 'NI', 'PA', 'PY', 'SV', 'UY', 'VE'];
const servicios = {};
function elegir(oferta) {
  const halladas = new Set();
  for (const p of [...(oferta?.flatrate || []), ...(oferta?.free || []), ...(oferta?.ads || [])]) {
    // Los "canales" dentro de otra plataforma se pagan aparte; no se cuentan.
    if (/channel/i.test(p.provider_name)) continue;
    const conocida = PLATAFORMAS.find(([patron]) => patron.test(p.provider_name));
    if (!conocida) continue;
    halladas.add(conocida[1]);
    servicios[conocida[1]] ||= { nombre: conocida[2], logo: p.logo_path };
  }
  return [...halladas];
}
let conPlataforma = 0;
for (const s of datos.series) {
  if (!s.tmdb) continue;
  let r;
  try { r = await tmdb(`/tv/${s.tmdb}/watch/providers`); } catch (e) { console.log('Sin plataformas:', s.titulo, e.message); continue; }
  s.donde = {};
  for (const pais of PAISES) {
    const lista = elegir(r?.results?.[pais]);
    if (lista.length) s.donde[pais] = lista;
  }
  s.plataformas = (s.donde.CL || []).map((id) => ({ id, ...servicios[id] }));
  s.dondeVer = s.plataformas.length ? r.results.CL.link : null;
  if (Object.keys(s.donde).length) conPlataforma++;
}
if (Object.keys(servicios).length) datos.servicios = servicios;
console.log('Series con plataforma:', conPlataforma);

// Índice para el sitemap: episodios con sinopsis de cada serie.
const indice = {};
for (const s of datos.series) {
  const archivo = `data/episodios/${s.id}.json`;
  if (fs.existsSync(archivo)) indice[s.id] = JSON.parse(fs.readFileSync(archivo)).filter((e) => e.resumen).map((e) => `${e.t}/${e.n}`);
}
fs.writeFileSync('data/indice.json', JSON.stringify(indice));

datos.actualizado = hoy;
fs.writeFileSync('data/catalogo.json', JSON.stringify(datos));
console.log('Series:', datos.series.length, '· personas:', datos.personas.length, '· revisadas:', n);
