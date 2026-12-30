// Busca capítulos completos en los canales oficiales de YouTube y los relaciona con las series del catálogo.
// Necesita el secreto YOUTUBE_API_KEY (YouTube Data API v3).
import fs from 'node:fs';

const CLAVE = (process.env.YOUTUBE_API_KEY || '').trim();
if (!CLAVE) { console.log('Sin YOUTUBE_API_KEY: se omite la búsqueda de capítulos gratis.'); process.exit(0); }
const BASE = process.env.YT_BASE || 'https://www.googleapis.com/youtube/v3';
// Solo canales de las propias televisoras. No agregar canales de terceros.
const CANALES = [['@kbsworldtv', 'KBS World TV'], ['@MBCdrama', 'MBC Drama'], ['@SBSWorld', 'SBS World'], ['@SBSDrama', 'SBS Drama']];
const PAIS = 'CL';

async function yt(recurso, params) {
  const url = new URL(`${BASE}/${recurso}`);
  for (const [k, v] of Object.entries({ ...params, key: CLAVE })) if (v !== undefined) url.searchParams.set(k, v);
  const r = await fetch(url);
  if (r.status === 404) return { items: [] };
  if (!r.ok) throw new Error(`YouTube ${r.status} en ${recurso}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
async function todo(recurso, params) {
  const items = [];
  let pageToken;
  do {
    const r = await yt(recurso, { ...params, maxResults: 50, pageToken });
    items.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return items;
}

const limpiar = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const catalogo = JSON.parse(fs.readFileSync('data/catalogo.json')).series;
// Se compara con el título coreano original o el título mostrado, como palabras completas.
const claves = catalogo.flatMap((s) => [...new Set([s.original, s.titulo].map(limpiar))]
  .filter((t) => (/\p{Script=Hangul}/u.test(t) ? t.replace(/ /g, '').length >= 2 : t.length >= 5))
  .map((t) => [t, s])).sort((a, b) => b[0].length - a[0].length);
// El título de la lista se parte en sus nombres ("Healer | 힐러 [KBS WORLD]") y alguno debe coincidir entero.
const nombres = (titulo) => titulo.split(/[|\[\]()【】/]| - /).map(limpiar).filter(Boolean);
const buscarSerie = (titulo) => { const n = nombres(titulo); return claves.find(([t]) => n.includes(t))?.[1]; };

const numero = (titulo) => Number((titulo.match(/(?:\bEP(?:ISODE)?\.?\s*|\bE|제\s*)(\d{1,3})\b/i) || titulo.match(/(\d{1,3})\s*회/) || [])[1]) || null;
const minutos = (iso) => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(iso || ''); return m ? (Number(m[1]) || 0) * 60 + (Number(m[2]) || 0) : 0; };
const disponible = (v) => {
  const r = v.contentDetails?.regionRestriction;
  if (r?.blocked?.includes(PAIS) || (r?.allowed && !r.allowed.includes(PAIS))) return false;
  return v.status?.embeddable && v.status?.privacyStatus === 'public';
};

const hallado = {};
const sinSerie = [];
for (const [handle, canal] of CANALES) {
  const c = (await yt('channels', { part: 'id', forHandle: handle })).items?.[0];
  if (!c) { console.log('No se encontró el canal', handle); continue; }
  const listas = await todo('playlists', { part: 'snippet,contentDetails', channelId: c.id });
  console.log(canal, 'listas:', listas.length);
  for (const l of listas) {
    const titulo = l.snippet.title;
    if (l.contentDetails.itemCount < 4 || /highlight|preview|teaser|clip|recap|ost|making|behind|interview|shorts|예고|하이라이트|모음/i.test(titulo)) continue;
    if (/[\p{Script=Arabic}\p{Script=Cyrillic}]/u.test(titulo)) continue; // listas con subtítulos solo en árabe o ruso
    const s = buscarSerie(titulo);
    if (!s) { if (/full episode|전편|다시보기/i.test(titulo)) sinSerie.push(`${canal}: ${titulo}`); continue; }
    const ids = (await todo('playlistItems', { part: 'contentDetails', playlistId: l.id })).map((i) => i.contentDetails.videoId);
    // Un capítulo puede venir entero (25 minutos o más) o dividido en partes: "EP01 (1/3)".
    const caps = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const r = await yt('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(',') });
      for (const v of r.items || []) {
        const n = numero(v.snippet.title), m = minutos(v.contentDetails.duration);
        if (v.snippet.channelId !== c.id || !n || !disponible(v)) continue;
        const p = /\((\d)\s*\/\s*(\d)\)/.exec(v.snippet.title);
        const partes = p ? Number(p[2]) : 1, parte = p ? Number(p[1]) : 1;
        if (partes > 1 ? m < 8 : m < 25) continue;
        const cap = caps.get(n) || caps.set(n, {}).get(n);
        (cap[partes] ||= new Map()).set(parte, partes > 1 ? { id: v.id, n, parte, partes, minutos: m } : { id: v.id, n, minutos: m });
      }
    }
    // Solo capítulos completos: el video entero o todas sus partes.
    const numeros = [], videos = [];
    for (const [n, cap] of [...caps].sort((a, b) => a[0] - b[0])) {
      const completo = Object.keys(cap).map(Number).sort((a, b) => a - b).find((t) => cap[t].size === t);
      if (!completo) continue;
      numeros.push(n);
      videos.push(...[...cap[completo].entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]));
    }
    // Debe estar el primer capítulo y al menos la mitad de la serie.
    if (numeros.length < 4 || numeros[0] !== 1 || numeros.length < (s.episodios || 8) / 2) continue;
    if (!hallado[s.id] || hallado[s.id].capitulos < numeros.length) hallado[s.id] = { canal, lista: l.id, capitulos: numeros.length, videos };
  }
}
fs.writeFileSync('data/gratis.json', JSON.stringify(hallado));
console.log('Series con capítulos gratis:', Object.keys(hallado).length);
for (const [id, g] of Object.entries(hallado)) console.log(' ', catalogo.find((s) => s.id === Number(id)).titulo, '·', g.canal, '·', g.capitulos);
console.log('Listas de capítulos sin serie en el catálogo:', sinSerie.length);
for (const x of sinSerie.slice(0, 60)) console.log('  ?', x);
