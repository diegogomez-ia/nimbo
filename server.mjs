import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import crypto from 'node:crypto';

const ROOT = path.resolve(process.env.APUNTES_DIR || path.join(os.homedir(), 'Desktop', 'apuntes-cursos'));
const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = process.env.PORT === undefined ? 4747 : Number(process.env.PORT);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.png': 'image/png', '.mjs': 'text/javascript; charset=utf-8', '.pdf': 'application/pdf' };
const EXT = { nota: '.html', pizarra: '.excalidraw', carpeta: '' };
const ESCENA_VACIA = '{"type":"excalidraw","version":2,"source":"nimbo","elements":[],"appState":{},"files":{}}';
const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const byName = (a, b) => cmp(a.name, b.name);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m = 'Ruta no válida') => new HttpError(400, m);

const MAX_DEPTH = 12; // protección: tramos máximos de una ruta (carpetas + nota)

// Ruta lógica "a/b/c" -> ruta real (la nota lleva .html, la pizarra .excalidraw). `tipo`: 'nota' | 'pizarra' | 'carpeta' | 'pdf' (true/false = nota/carpeta). El PDF lleva la extensión en el propio nombre.
function resolveP(p, tipo = 'carpeta') {
  if (tipo === true) tipo = 'nota'; else if (!tipo) tipo = 'carpeta';
  if (!(tipo in EXT) && tipo !== 'pdf') throw bad('Tipo no válido');
  if (typeof p !== 'string') throw bad();
  const parts = p.split('/');
  if (parts.length > MAX_DEPTH || parts.some((s) => !s.trim() || s.length > 200 || s.startsWith('.') || s.includes('\\') || s.includes('\0'))) throw bad();
  // Windows: caracteres prohibidos (y «a:b» = stream NTFS) y nombres de dispositivo reservados
  if (process.platform === 'win32' && parts.some((s) => /[<>:"|?*]/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(s.trim()))) throw bad();
  const abs = path.resolve(ROOT, ...parts.map((s, i) => (i === parts.length - 1 ? s + (EXT[tipo] ?? '') : s)));
  if (tipo === 'pdf' && !/\.pdf$/i.test(abs)) throw bad('El nombre tiene que terminar en .pdf');
  if (!abs.startsWith(ROOT + path.sep)) throw bad();
  return { parts, abs, tipo };
}
// Nota, pizarra y carpeta hermanas no pueden llamarse igual (sus rutas lógicas coincidirían): rutas de los otros dos tipos.
const gemelas = ({ abs, tipo }) => { const base = abs.slice(0, abs.length - (EXT[tipo] ?? '').length); return Object.keys(EXT).filter((t) => t !== tipo).map((t) => base + EXT[t]); };
const hayGemela = async (r) => (await Promise.all(gemelas(r).map(exists))).some(Boolean);

// Árbol recursivo: { notas: [nombres], pizarras: [nombres], carpetas: [{ name, notas, carpetas }] }; la raíz no lleva name.
async function listTree(d = ROOT, nivel = 0) {
  const es = (await fs.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => !e.name.startsWith('.'));
  const carpetas = [];
  if (nivel < MAX_DEPTH - 1) for (const e of es.filter((e) => e.isDirectory()).sort(byName)) carpetas.push({ name: e.name, ...(await listTree(path.join(d, e.name), nivel + 1)) });
  const nombres = (ext) => es.filter((e) => e.isFile() && e.name.endsWith(ext)).map((e) => e.name.slice(0, -ext.length)).sort(cmp);
  return { notas: nombres('.html'), pizarras: nombres('.excalidraw'), carpetas, pdfs: es.filter((e) => e.isFile() && /\.pdf$/i.test(e.name)).map((e) => e.name).sort(cmp) };
}

const exists = (p) => fs.lstat(p).then(() => true, () => false);

async function readBody(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 20e6) throw new HttpError(413, 'Contenido demasiado grande'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req) {
  try { return JSON.parse(await readBody(req)); } catch (e) { if (e.status) throw e; throw bad('JSON no válido'); }
}

// ---- Dictado local con whisper.cpp ----
const MODELOS_DIR = process.env.APUNTES_MODELOS || path.join(os.homedir(), '.apuntes', 'modelos');
const MODELO = /^[\w.-]+$/.test(process.env.APUNTES_MODELO || '') ? process.env.APUNTES_MODELO : 'large-v3-turbo-q5_0';
const MODELO_MB = { tiny: 78, base: 148, small: 488, 'large-v3-turbo-q5_0': 574 }[MODELO] || null;
const MODELO_FILE = path.join(MODELOS_DIR, `ggml-${MODELO}.bin`);
const MODELO_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${MODELO}.bin`;
const WIN = process.platform === 'win32', CLI = WIN ? 'whisper-cli.exe' : 'whisper-cli';
let descarga = null; // null | { hecho, total } | { error }

async function findWhisper() {
  const dirs = [...(process.env.PATH || '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', MODELOS_DIR].filter(Boolean);
  for (const d of dirs) { const p = path.join(d, CLI); if (await fs.stat(p).then((s) => s.isFile(), () => false)) return p; }
  return null;
}

async function descargarModelo() {
  const part = MODELO_FILE + '.part';
  try {
    await fs.mkdir(MODELOS_DIR, { recursive: true });
    const r = await fetch(MODELO_URL);
    if (!r.ok || !r.body) throw new Error(`Hugging Face respondió ${r.status}`);
    if (new URL(r.url).protocol !== 'https:') throw new Error('Descarga no segura');
    const total = Number(r.headers.get('content-length')) || 0;
    descarga = { hecho: 0, total };
    const src = Readable.fromWeb(r.body);
    src.on('data', (c) => { descarga.hecho += c.length; });
    await pipeline(src, createWriteStream(part));
    if (total && descarga.hecho !== total) throw new Error('La descarga quedó incompleta');
    await fs.rename(part, MODELO_FILE);
    descarga = null;
  } catch (e) {
    await fs.rm(part, { force: true });
    descarga = { error: 'No se pudo descargar el modelo de voz: ' + e.message };
  }
}

async function readRaw(req, max, grande = 'Audio demasiado grande') {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new HttpError(413, grande); chunks.push(c); }
  return Buffer.concat(chunks);
}

async function dictar(req) {
  if (!/^audio\/(x-)?wav\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'El audio debe enviarse como audio/wav');
  const wav = await readRaw(req, 200e6);
  if (!wav.length) throw bad('Audio vacío');
  const cli = await findWhisper();
  if (!cli) throw new HttpError(409, `Falta whisper.cpp. En Mac: brew install whisper.cpp. En Windows: descarga whisper-bin-x64.zip de las releases de whisper.cpp y pon whisper-cli.exe en ${MODELOS_DIR}`);
  if (!(await exists(MODELO_FILE))) throw new HttpError(409, 'Falta el modelo de voz; descárgalo primero');
  const tmp = path.join(os.tmpdir(), `apuntes-dictado-${crypto.randomUUID()}.wav`);
  try {
    await fs.writeFile(tmp, wav);
    const out = await new Promise((ok, ko) => execFile(cli, ['-m', MODELO_FILE, '-f', tmp, '-l', 'es', '-nt', '-np'], { timeout: 600e3, maxBuffer: 50e6 }, (e, so) => (e ? ko(e) : ok(so))));
    return { texto: out.replace(/\s+/g, ' ').trim() };
  } catch (e) {
    if (e.status) throw e;
    throw new HttpError(500, 'Whisper no pudo transcribir el audio');
  } finally { await fs.rm(tmp, { force: true }); }
}

// Fotos HEIC (iPhone) → JPEG con sips de macOS: Chromium no las sabe leer. En Windows no hay conversor del sistema.
async function heicAJpeg(req) {
  if (process.platform !== 'darwin') throw new HttpError(501, 'Las fotos HEIC solo se pueden abrir en Mac; pásala antes a JPG o PNG');
  const heic = await readRaw(req, 100e6, 'Foto demasiado grande');
  if (!heic.length) throw bad('Foto vacía');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nimbo-heic-'));
  try {
    const ent = path.join(dir, 'foto.heic'), sal = path.join(dir, 'foto.jpg');
    await fs.writeFile(ent, heic);
    await new Promise((ok, ko) => execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', ent, '--out', sal], { timeout: 60e3 }, (e) => (e ? ko(e) : ok())));
    return await fs.readFile(sal);
  } catch (e) {
    if (e.status) throw e;
    throw new HttpError(415, 'No se ha podido leer esa foto HEIC');
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

async function handleApi(req, res, url) {
  const { pathname: r } = url, m = req.method;
  const ok = (data = { ok: true }) => send(res, 200, JSON.stringify(data), 'application/json; charset=utf-8');
  if (r === '/api/dictado' && m === 'GET') return ok({ whisper: !!(await findWhisper()), modelo: await exists(MODELO_FILE), nombre: MODELO, mb: MODELO_MB, descarga });
  if (r === '/api/dictado/modelo' && m === 'POST') { if (!descarga || descarga.error) { descarga = { hecho: 0, total: 0 }; descargarModelo(); } return ok(); }
  if (r === '/api/dictado' && m === 'POST') return ok(await dictar(req));
  if (r === '/api/heic' && m === 'POST') return send(res, 200, await heicAJpeg(req), 'image/jpeg');
  if (r === '/api/tree' && m === 'GET') return ok(await listTree());
  if (r === '/api/info' && m === 'GET') return ok({ nombre: path.basename(ROOT) });
  if ((r === '/api/note' || r === '/api/pizarra') && (m === 'GET' || m === 'PUT')) {
    const pizarra = r === '/api/pizarra';
    const { abs } = resolveP(url.searchParams.get('path'), pizarra ? 'pizarra' : 'nota');
    if (m === 'GET') return send(res, 200, await fs.readFile(abs, 'utf8'), pizarra ? MIME['.json'] : MIME['.html']);
    if (!(await exists(abs))) throw new HttpError(404, pizarra ? 'La pizarra no existe' : 'La nota no existe'); // se crean por /api/create; no resucitar una borrada
    const cuerpo = await readBody(req);
    if (pizarra) { let j; try { j = JSON.parse(cuerpo); } catch { /* j queda sin definir */ } if (j?.type !== 'excalidraw') throw bad('La pizarra no es un JSON de Excalidraw'); }
    const tmp = `${abs}.${process.pid}.${crypto.randomUUID()}.tmp`; // único: dos PUT a la vez no pueden pisarse el temporal
    await fs.writeFile(tmp, cuerpo);
    await fs.rename(tmp, abs);
    return ok();
  }
  if (r === '/api/pdf' && m === 'GET') return send(res, 200, await fs.readFile(resolveP(url.searchParams.get('path'), 'pdf').abs), MIME['.pdf']);
  if (r === '/api/create' && m === 'POST') {
    const { tipo, path: p } = await readJson(req);
    if (!(tipo in EXT)) throw bad('Tipo no válido');
    const r = resolveP(p, tipo), abs = r.abs;
    if (await hayGemela(r)) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    if (!(await fs.stat(path.dirname(abs)).then((s) => s.isDirectory(), () => false))) throw new HttpError(404, 'La carpeta de destino no existe');
    if (tipo === 'carpeta') await fs.mkdir(abs); else await fs.writeFile(abs, tipo === 'pizarra' ? ESCENA_VACIA : '', { flag: 'wx' });
    return ok();
  }
  if (r === '/api/rename' && m === 'POST') {
    const b = await readJson(req);
    const t = b.tipo || (b.nota ? 'nota' : 'carpeta'), a = resolveP(b.from, t), z = resolveP(b.to, t);
    if (a.parts.slice(0, -1).join('/') !== z.parts.slice(0, -1).join('/')) throw bad('Solo se puede cambiar el nombre, no la ubicación');
    if (!(await exists(a.abs))) throw new HttpError(404, 'No existe lo que quieres renombrar');
    if (a.abs.toLowerCase() !== z.abs.toLowerCase() && (await exists(z.abs))) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    if (await hayGemela(z)) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    await fs.rename(a.abs, z.abs);
    return ok();
  }
  if (r === '/api/delete' && m === 'POST') {
    const b = await readJson(req), { abs } = resolveP(b.path, b.tipo || (b.nota ? 'nota' : 'carpeta'));
    if (!(await exists(abs))) throw new HttpError(404, 'No existe lo que quieres borrar');
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    const dir = path.join(ROOT, '.papelera');
    await fs.mkdir(dir, { recursive: true });
    let dest = path.join(dir, `${stamp}-${path.basename(abs)}`), i = 1;
    while (await exists(dest)) dest = path.join(dir, `${stamp}-${i++}-${path.basename(abs)}`);
    await fs.rename(abs, dest);
    return ok();
  }
  throw new HttpError(404, 'Ruta de API desconocida');
}

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

async function handleStatic(res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { throw bad(); }
  const abs = path.resolve(PUB, '.' + (p === '/' ? '/index.html' : p));
  if (!abs.startsWith(PUB + path.sep)) throw bad();
  send(res, 200, await fs.readFile(abs), MIME[path.extname(abs)] || 'application/octet-stream');
}

export const server = http.createServer(async (req, res) => {
  try {
    // Protege la API local frente a webs externas (DNS rebinding / CSRF).
    const host = req.headers.host || '', origin = req.headers.origin;
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (origin && origin !== `http://${host}`)) throw new HttpError(403, 'Acceso no permitido');
    const url = new URL(req.url, `http://${host}`);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url); else await handleStatic(res, url);
  } catch (e) {
    const status = e.status || ({ ENOENT: 404, EEXIST: 409, ENAMETOOLONG: 400, EISDIR: 400 }[e.code]) || 500;
    const msg = e.status ? e.message : ({ 404: 'No se ha encontrado', 409: 'Ya existe un elemento con ese nombre', 400: 'Ruta no válida' }[status] || 'Error interno del servidor');
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, JSON.stringify({ error: msg }), 'application/json; charset=utf-8');
  }
});

await fs.mkdir(ROOT, { recursive: true });
// Puerto ocupado (otra copia, otro programa): cualquiera libre antes que no arrancar.
server.on('error', (e) => { if (e.code === 'EADDRINUSE' && PORT) server.listen(0, '127.0.0.1'); else throw e; });
server.listen(PORT, '127.0.0.1', () => console.log(`Nimbo en http://127.0.0.1:${server.address().port}  (datos: ${ROOT})`));
