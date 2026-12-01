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
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const byName = (a, b) => cmp(a.name, b.name);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m = 'Ruta no válida') => new HttpError(400, m);

const MAX_DEPTH = 12; // protección: tramos máximos de una ruta (carpetas + nota)

// Ruta lógica "a/b/c" -> ruta real (la nota lleva .html). `nota`: el último tramo es una nota, no una carpeta.
function resolveP(p, nota = false) {
  if (typeof p !== 'string') throw bad();
  const parts = p.split('/');
  if (parts.length > MAX_DEPTH || parts.some((s) => !s.trim() || s.length > 200 || s.startsWith('.') || s.includes('\\') || s.includes('\0'))) throw bad();
  // Windows: caracteres prohibidos (y «a:b» = stream NTFS) y nombres de dispositivo reservados
  if (process.platform === 'win32' && parts.some((s) => /[<>:"|?*]/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(s.trim()))) throw bad();
  const abs = path.resolve(ROOT, ...parts.map((s, i) => (nota && i === parts.length - 1 ? s + '.html' : s)));
  if (!abs.startsWith(ROOT + path.sep)) throw bad();
  return { parts, abs, nota };
}
// Una nota y una carpeta hermanas no pueden llamarse igual (sus rutas lógicas coincidirían).
const gemela = ({ abs, nota }) => (nota ? abs.slice(0, -5) : abs + '.html');

// Árbol recursivo: { notas: [nombres], carpetas: [{ name, notas, carpetas }] }; la raíz no lleva name.
async function listTree(d = ROOT, nivel = 0) {
  const es = (await fs.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => !e.name.startsWith('.'));
  const carpetas = [];
  if (nivel < MAX_DEPTH - 1) for (const e of es.filter((e) => e.isDirectory()).sort(byName)) carpetas.push({ name: e.name, ...(await listTree(path.join(d, e.name), nivel + 1)) });
  return { notas: es.filter((e) => e.isFile() && e.name.endsWith('.html')).map((e) => e.name.slice(0, -5)).sort(cmp), carpetas };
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

async function readRaw(req, max) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new HttpError(413, 'Audio demasiado grande'); chunks.push(c); }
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

async function handleApi(req, res, url) {
  const { pathname: r } = url, m = req.method;
  const ok = (data = { ok: true }) => send(res, 200, JSON.stringify(data), 'application/json; charset=utf-8');
  if (r === '/api/dictado' && m === 'GET') return ok({ whisper: !!(await findWhisper()), modelo: await exists(MODELO_FILE), nombre: MODELO, mb: MODELO_MB, descarga });
  if (r === '/api/dictado/modelo' && m === 'POST') { if (!descarga || descarga.error) { descarga = { hecho: 0, total: 0 }; descargarModelo(); } return ok(); }
  if (r === '/api/dictado' && m === 'POST') return ok(await dictar(req));
  if (r === '/api/tree' && m === 'GET') return ok(await listTree());
  if (r === '/api/note' && (m === 'GET' || m === 'PUT')) {
    const { abs } = resolveP(url.searchParams.get('path'), true);
    if (m === 'GET') return send(res, 200, await fs.readFile(abs, 'utf8'), MIME['.html']);
    if (!(await exists(abs))) throw new HttpError(404, 'La nota no existe'); // las notas se crean por /api/create; no resucitar una borrada
    const tmp = `${abs}.${process.pid}.${crypto.randomUUID()}.tmp`; // único: dos PUT a la vez no pueden pisarse el temporal
    await fs.writeFile(tmp, await readBody(req));
    await fs.rename(tmp, abs);
    return ok();
  }
  if (r === '/api/create' && m === 'POST') {
    const { tipo, path: p } = await readJson(req);
    if (tipo !== 'nota' && tipo !== 'carpeta') throw bad('Tipo no válido');
    const r = resolveP(p, tipo === 'nota'), abs = r.abs;
    if (await exists(gemela(r))) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    if (!(await fs.stat(path.dirname(abs)).then((s) => s.isDirectory(), () => false))) throw new HttpError(404, 'La carpeta de destino no existe');
    if (tipo === 'nota') await fs.writeFile(abs, '', { flag: 'wx' }); else await fs.mkdir(abs);
    return ok();
  }
  if (r === '/api/rename' && m === 'POST') {
    const b = await readJson(req);
    const a = resolveP(b.from, !!b.nota), z = resolveP(b.to, !!b.nota);
    if (a.parts.slice(0, -1).join('/') !== z.parts.slice(0, -1).join('/')) throw bad('Solo se puede cambiar el nombre, no la ubicación');
    if (!(await exists(a.abs))) throw new HttpError(404, 'No existe lo que quieres renombrar');
    if (a.abs.toLowerCase() !== z.abs.toLowerCase() && (await exists(z.abs))) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    if (await exists(gemela(z))) throw new HttpError(409, 'Ya existe un elemento con ese nombre');
    await fs.rename(a.abs, z.abs);
    return ok();
  }
  if (r === '/api/delete' && m === 'POST') {
    const { abs } = resolveP(...(({ path: p, nota }) => [p, !!nota])(await readJson(req)));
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
