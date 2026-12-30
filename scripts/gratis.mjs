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
const revisadas = [];
const sinSerie = [];
for (const [handle, canal] of CANALES) {
  const c = (await yt('channels', { part: 'id', forHandle: handle })).items?.[0];
  if (!c) { console.log('No se encontró el canal', handle); continue; }
  const listas = await todo('playlists', { part: 'snippet,contentDetails', channelId: c.id });
  console.log(canal, 'listas:', listas.length);
  for (const l of listas) {
    const titulo = l.snippet.title;
    revisadas.push(`${canal}\t${l.contentDetails.itemCount}\t${l.id}\t${titulo}`);
    if (l.contentDetails.itemCount < 4 || /highlight|preview|teaser|clip|recap|ost|making|behind|interview|shorts|예고|하이라이트|모음/i.test(titulo)) continue;
    const s = buscarSerie(titulo);
    if (!s) { if (/full episode|전편|다시보기/i.test(titulo)) sinSerie.push(`${canal}: ${titulo}`); continue; }
    const ids = (await todo('playlistItems', { part: 'contentDetails', playlistId: l.id })).map((i) => i.contentDetails.videoId);
    const videos = [];
    const d = { total: ids.length, visibles: 0, bloqueados: 0, sinInsertar: 0, cortos: 0, sinNumero: 0, ejemplo: '' };
    for (let i = 0; i < ids.length; i += 50) {
      const r = await yt('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(',') });
      for (const v of r.items || []) {
        const n = numero(v.snippet.title), m = minutos(v.contentDetails.duration);
        d.visibles++; d.ejemplo ||= `${m} min "${v.snippet.title}"`;
        if (!n) d.sinNumero++; else if (m < 25) d.cortos++; else if (!v.status?.embeddable) d.sinInsertar++; else if (!disponible(v)) d.bloqueados++;
        // Un capítulo completo dura al menos 25 minutos y es del canal oficial.
        if (v.snippet.channelId === c.id && n && m >= 25 && disponible(v)) videos.push({ id: v.id, n, minutos: m });
      }
    }
    const unicos = [...new Map(videos.map((v) => [v.n, v])).values()].sort((a, b) => a.n - b.n);
    console.log('DIAG', s.titulo, '|', canal, '|', titulo, '|', unicos.length, 'buenos', JSON.stringify(d));
    // Debe estar el primer capítulo y al menos la mitad de la serie.
    if (unicos.length < 4 || unicos[0].n !== 1 || unicos.length < (s.episodios || 8) / 2) continue;
    if (!hallado[s.id] || hallado[s.id].videos.length < unicos.length) hallado[s.id] = { canal, lista: l.id, videos: unicos };
  }
}
fs.writeFileSync('data/gratis-listas.txt', revisadas.join('\n'));
fs.writeFileSync('data/gratis.json', JSON.stringify(hallado));
console.log('Series con capítulos gratis:', Object.keys(hallado).length);
for (const [id, g] of Object.entries(hallado)) console.log(' ', catalogo.find((s) => s.id === Number(id)).titulo, '·', g.canal, '·', g.videos.length);
console.log('Listas de capítulos sin serie en el catálogo:', sinSerie.length);
for (const x of sinSerie.slice(0, 60)) console.log('  ?', x);
