// Revisa titulos.json antes de subirlo: node scripts/titulos.mjs
// Con --faltan lista series coreanas populares o recientes que aún no tienen su título explicado.
// Las reglas son las mismas de lib/titulos.js en el sitio: si cambia una, hay que cambiar la otra.
import { readFileSync } from 'node:fs';
const json = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const series = json('data/catalogo.json').series.filter((s) => (s.pais || '').split(',').includes('KR'));
const titulos = json('titulos.json');

const texto = (t, max) => typeof t === 'string' && t.trim().length > 0 && t.length <= max;
const hangul = (t, max) => texto(t, max) && /[가-힣]/.test(t);
const lista = (l, min, max, bien) => Array.isArray(l) && l.length >= min && l.length <= max && l.every(bien);
const limpio = (t) => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const sitioDe = (f) => { try { const u = new URL(f.url); return u.protocol === 'https:' ? u.hostname : ''; } catch { return ''; } };
const reglas = {
  titulo: (t, s) => hangul(t.titulo, 80) && limpio(t.titulo) === limpio(s.original),
  lectura: (t) => texto(t.lectura, 120) && !/[가-힣]/.test(t.lectura),
  partes: (t) => lista(t.partes, 1, 6, (p) => lista(p, 2, 2, (x) => texto(x, 60)) && hangul(p[0], 20)),
  explicacion: (t) => texto(t.explicacion, 320),
  expresiones: (t) => t.expresiones === undefined || lista(t.expresiones, 1, 3, (e) => lista(e, 4, 4, (x) => texto(x, 160)) && hangul(e[0], 30)),
  preguntas: (t) => t.preguntas === undefined || lista(t.preguntas, 1, 3, (p) => Array.isArray(p) && texto(p[0], 160) && lista(p[1], 3, 3, (x) => texto(x, 80))
    && new Set(p[1]).size === 3 && [0, 1, 2].includes(p[2]) && texto(p[3], 240) && (p[4] === undefined || hangul(p[4], 30)) && p.length <= 5),
  fuentes: (t) => lista(t.fuentes, 2, 6, (f) => texto(f?.nombre, 120) && sitioDe(f)) && new Set(t.fuentes.map(sitioDe)).size >= 2,
};

let malos = 0;
for (const [id, t] of Object.entries(titulos)) {
  const s = series.find((x) => String(x.id) === id);
  const fallas = !s ? ['no hay una serie coreana con ese id'] : !t || typeof t !== 'object' ? ['no es un objeto']
    : Object.keys(reglas).filter((r) => !reglas[r](t, s));
  if (fallas.length) { malos++; console.error(`MAL ${id} ${s?.titulo || ''}: ${fallas.join(', ')}`); }
}
console.log(`${Object.keys(titulos).length} títulos, ${malos} con problemas`);

if (process.argv.includes('--faltan')) {
  const faltan = series.filter((s) => !Object.hasOwn(titulos, s.id) && /[가-힣]/.test(s.original || '')
    && !(s.generos || []).some((g) => /reality|talk|documental|noticias|news/i.test(g)));
  const ver = (l) => l.slice(0, 15).forEach((s) => console.log(`  ${s.id} | ${s.titulo} | ${s.original} | ${s.estreno}`));
  const hoy = new Date().toISOString().slice(0, 10), desde = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  console.log('Estrenos de los últimos 60 días:');
  ver(faltan.filter((s) => s.estreno >= desde && s.estreno <= hoy).sort((a, b) => b.popularidad - a.popularidad));
  console.log('Más populares:');
  ver(faltan.sort((a, b) => b.popularidad - a.popularidad));
}
if (malos) process.exit(1);
