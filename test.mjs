import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const SCRATCH = os.tmpdir();
await fs.mkdir(SCRATCH, { recursive: true });
const dir = await fs.mkdtemp(path.join(SCRATCH, 'apuntes-test-'));
process.env.APUNTES_DIR = dir;
process.env.PORT = '0';
const { server } = await import('./server.mjs');
let base;

before(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await fs.rm(dir, { recursive: true, force: true }); });

async function call(method, url, body, raw) {
  const r = await fetch(base + url, { method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
}
const create = (tipo, p) => call('POST', '/api/create', { tipo, path: p });
const tree = async () => JSON.parse((await call('GET', '/api/tree')).text);

test('1. crear curso, módulo y nota', async () => {
  assert.equal((await create('carpeta', 'Mates')).status, 200);
  assert.equal((await create('carpeta', 'Mates/Álgebra')).status, 200);
  assert.equal((await create('nota', 'Mates/Álgebra/Clase 1')).status, 200);
  assert.equal((await create('nota', 'Mates/Álgebra/Clase 1')).status, 409);
  assert.deepEqual(await tree(), { notas: [], pizarras: [], carpetas: [{ name: 'Mates', notas: [], pizarras: [], carpetas: [{ name: 'Álgebra', notas: ['Clase 1'], pizarras: [], carpetas: [], pdfs: [] }], pdfs: [] }], pdfs: [] });
});

test('2. guardar y leer HTML idéntico', async () => {
  const html = '<h1>Hola</h1><p style="color:#B42318">a → b &amp; ñ</p>';
  assert.equal((await call('PUT', '/api/note?path=Mates/%C3%81lgebra/Clase%201', html, true)).status, 200);
  assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent('Mates/Álgebra/Clase 1'))).text, html);
  assert.deepEqual((await fs.readdir(path.join(dir, 'Mates', 'Álgebra'))), ['Clase 1.html']); // sin .tmp
});

test('3. renombrar y 409 si existe', async () => {
  await create('nota', 'Mates/Álgebra/Otra');
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/Álgebra/Clase 1', to: 'Mates/Álgebra/Intro', nota: true })).status, 200);
  assert.deepEqual((await tree()).carpetas[0].carpetas[0].notas, ['Intro', 'Otra']);
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/Álgebra/Intro', to: 'Mates/Álgebra/Otra', nota: true })).status, 409);
});

test('4. borrar mueve a .papelera', async () => {
  assert.equal((await call('POST', '/api/delete', { path: 'Mates/Álgebra/Intro', nota: true })).status, 200);
  assert.ok(!(await tree()).carpetas[0].carpetas[0].notas.includes('Intro'));
  const f = (await fs.readdir(path.join(dir, '.papelera'))).find((n) => n.endsWith('-Intro.html'));
  assert.ok(f && /^\d{4}-\d\d-\d\d-\d{6}-/.test(f));
  assert.equal(await fs.readFile(path.join(dir, '.papelera', f), 'utf8'), '<h1>Hola</h1><p style="color:#B42318">a → b &amp; ñ</p>');
});

test('5. rutas peligrosas dan 400', async () => {
  await fs.mkdir(path.join(dir, '.obsidian'));
  for (const p of ['../fuera', '/etc/passwd', '.obsidian', 'Mates/../../x/y', '']) {
    assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent(p))).status, 400, 'GET ' + p);
    assert.equal((await call('PUT', '/api/note?path=' + encodeURIComponent(p), 'x', true)).status, 400, 'PUT ' + p);
    assert.equal((await call('POST', '/api/rename', { from: p, to: 'Mates/nuevo' })).status, 400, 'rename from ' + p);
    assert.equal((await call('POST', '/api/rename', { from: 'Mates/Álgebra', to: p })).status, 400, 'rename to ' + p);
    assert.equal((await call('POST', '/api/delete', { path: p })).status, 400, 'DELETE ' + p);
    assert.equal((await create('carpeta', p)).status, 400, 'create ' + p);
  }
  await fs.access(path.join(dir, '.obsidian'));
});

test('6. se ignoran .md y carpetas con punto', async () => {
  await fs.writeFile(path.join(dir, 'Bienvenido.md'), 'x');
  await fs.mkdir(path.join(dir, '.oculta', 'm'), { recursive: true });
  await fs.mkdir(path.join(dir, 'Mates', '.git'));
  await fs.writeFile(path.join(dir, 'Mates', 'Álgebra', 'apunte.md'), 'x');
  await fs.writeFile(path.join(dir, 'Mates', 'Álgebra', '.secreta.html'), 'x');
  assert.deepEqual(await tree(), { notas: [], pizarras: [], carpetas: [{ name: 'Mates', notas: [], pizarras: [], carpetas: [{ name: 'Álgebra', notas: ['Otra'], pizarras: [], carpetas: [], pdfs: [] }], pdfs: [] }], pdfs: [] });
});

test('7. orden natural', async () => {
  for (const n of ['Clase 10', 'Clase 2', 'Clase 1']) await create('nota', `Mates/Álgebra/${n}`);
  assert.deepEqual((await tree()).carpetas[0].carpetas[0].notas, ['Clase 1', 'Clase 2', 'Clase 10', 'Otra']);
});

test('8. nota suelta en el curso: crear, guardar, renombrar y borrar', async () => {
  assert.equal((await create('nota', 'Mates/Resumen')).status, 200);
  assert.equal((await create('nota', 'Mates/Resumen')).status, 409);
  assert.equal((await create('carpeta', 'Mates/Resumen')).status, 409); // mismo nombre que la nota hermana
  assert.deepEqual((await tree()).carpetas[0].notas, ['Resumen']);
  assert.equal((await call('PUT', '/api/note?path=Mates/Resumen', '<p>hola</p>', true)).status, 200);
  assert.equal((await call('GET', '/api/note?path=Mates/Resumen')).text, '<p>hola</p>');
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/Resumen', to: 'Mates/Apuntes', nota: true })).status, 200);
  assert.deepEqual((await tree()).carpetas[0].notas, ['Apuntes']);
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/Álgebra', to: 'Mates/Apuntes' })).status, 409);
  assert.equal((await call('POST', '/api/delete', { path: 'Mates/Apuntes', nota: true })).status, 200);
  assert.deepEqual((await tree()).carpetas[0].notas, []);
  assert.equal((await tree()).carpetas[0].carpetas.length, 1); // la carpeta sigue ahí
  assert.ok((await fs.readdir(path.join(dir, '.papelera'))).some((n) => n.endsWith('-Apuntes.html')));
});

test('9. carpetas anidadas, notas en la raíz y en niveles profundos', async () => {
  let p = 'Mates';
  for (const n of ['A', 'B', 'C']) { p += '/' + n; assert.equal((await create('carpeta', p)).status, 200); }
  assert.equal((await create('nota', p + '/Hondo')).status, 200); // Mates/A/B/C/Hondo
  assert.equal((await create('nota', 'SueltaRaiz')).status, 200);
  assert.equal((await create('carpeta', 'SueltaRaiz')).status, 409); // gemela en la raíz
  assert.equal((await create('nota', 'Mates/A/B/C')).status, 409); // gemela a profundidad
  assert.equal((await create('nota', 'Nada/Existe/x')).status, 404);
  const t = await tree(), a = t.carpetas[0].carpetas.find((c) => c.name === 'A');
  assert.deepEqual(t.notas, ['SueltaRaiz']);
  assert.deepEqual(a.carpetas[0].carpetas[0].notas, ['Hondo']);
  assert.equal((await call('PUT', '/api/note?path=' + encodeURIComponent('Mates/A/B/C/Hondo'), '<p>x</p>', true)).status, 200);
  assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent('Mates/A/B/C/Hondo'))).text, '<p>x</p>');
  assert.equal((await call('GET', '/api/note?path=SueltaRaiz')).status, 200);
});

test('10. renombrar y borrar carpeta anidada', async () => {
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/A/B', to: 'Mates/A/Z' })).status, 200);
  assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent('Mates/A/Z/C/Hondo'))).status, 200);
  assert.equal((await call('POST', '/api/rename', { from: 'Mates/A/Z', to: 'Mates/A/Z/otra' })).status, 400); // no mover de sitio
  assert.equal((await call('POST', '/api/delete', { path: 'Mates/A/Z' })).status, 200);
  assert.equal((await call('GET', '/api/note?path=' + encodeURIComponent('Mates/A/Z/C/Hondo'))).status, 404);
  assert.ok((await fs.readdir(path.join(dir, '.papelera'))).some((n) => n.endsWith('-Z')));
  assert.deepEqual((await tree()).carpetas[0].carpetas.find((c) => c.name === 'A').carpetas, []);
});

test('11. rutas malas y profundidad excesiva', async () => {
  const largo = (n) => Array.from({ length: n }, (_, i) => 'd' + i).join('/');
  assert.equal((await create('carpeta', 'a\\b')).status, 400);
  assert.equal((await create('carpeta', 'a/\0b')).status, 400);
  assert.equal((await create('carpeta', 'a/' + 'x'.repeat(201))).status, 400);
  assert.equal((await create('carpeta', 'a//b')).status, 400);
  assert.equal((await create('carpeta', 'a/.b')).status, 400);
  assert.equal((await create('carpeta', 'a/../b')).status, 400);
  assert.equal((await create('otra', 'a')).status, 400);
  assert.equal((await create('carpeta', largo(13))).status, 400);
  assert.equal((await create('nota', largo(13))).status, 400);
  // 12 tramos es el máximo: se crea la cadena entera
  let p = '';
  for (let i = 0; i < 12; i++) { p += (p ? '/' : '') + 'd' + i; assert.equal((await create('carpeta', p)).status, 200, p); }
  assert.equal((await create('nota', p + '/x')).status, 400);
});

test('12. Host y Origin no locales dan 403', async () => {
  const http = await import('node:http');
  const pet = (headers) => new Promise((ok) => http.get(base + '/api/tree', { headers }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(await pet({ Host: 'evil.com' }), 403);
  assert.equal(await pet({ Origin: 'http://evil.com' }), 403);
});

test('13. dictado: estado, 415 y 400', async () => {
  const g = JSON.parse((await call('GET', '/api/dictado')).text);
  assert.equal(typeof g.whisper, 'boolean'); assert.equal(typeof g.modelo, 'boolean');
  assert.equal(typeof g.nombre, 'string'); assert.ok('mb' in g && 'descarga' in g);
  const post = (type, body) => fetch(base + '/api/dictado', { method: 'POST', headers: { 'Content-Type': type }, body }).then((r) => r.status);
  assert.equal(await post('text/plain', 'x'), 415);
  assert.equal(await post('audio/wav', ''), 400);
});

test('HEIC: foto del iPhone → JPEG (Mac); vacía 400, basura 415', { skip: process.platform !== 'darwin' && 'sips solo existe en macOS' }, async () => {
  const t = path.join(dir, '..', `heic-${process.pid}`); await fs.mkdir(t, { recursive: true });
  try {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNk+M/AwMDAxMDAwMDAAAANBQEBKSZ4ZwAAAABJRU5ErkJggg==', 'base64');
    await fs.writeFile(path.join(t, 'a.png'), png);
    execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', path.join(t, 'a.png'), '--out', path.join(t, 'a.heic')], { stdio: 'ignore' });
    const r = await fetch(base + '/api/heic', { method: 'POST', body: await fs.readFile(path.join(t, 'a.heic')) });
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual([...new Uint8Array(await r.arrayBuffer()).slice(0, 3)], [0xff, 0xd8, 0xff]);
  } finally { await fs.rm(t, { recursive: true, force: true }); }
  const post = (body) => fetch(base + '/api/heic', { method: 'POST', body }).then((r) => r.status);
  assert.equal(await post(''), 400);
  assert.equal(await post('basura'), 415);
});

test('app.js pasa node --check', () => {
  execFileSync('node', ['--check', new URL('./public/app.js', import.meta.url).pathname]);
});

test('PUT: nota inexistente => 404 sin crearla; dos PUT a la vez => ambos 200', async () => {
  assert.equal((await call('PUT', '/api/note?path=Fantasma', 'x', true)).status, 404);
  assert.equal((await call('GET', '/api/note?path=Fantasma')).status, 404);
  assert.equal((await create('nota', 'Doble')).status, 200);
  const rs = await Promise.all([1, 2, 3, 4, 5].map((i) => call('PUT', '/api/note?path=Doble', '<p>' + i + '</p>', true)));
  assert.deepEqual(rs.map((r) => r.status), [200, 200, 200, 200, 200]);
});

test('pizarras: crear, leer, guardar, renombrar, borrar', async () => {
  assert.equal((await create('pizarra', 'PizA')).status, 200);
  assert.equal((await create('pizarra', 'PizA')).status, 409);
  const vacia = JSON.parse((await call('GET', '/api/pizarra?path=PizA')).text);
  assert.deepEqual(vacia, { type: 'excalidraw', version: 2, source: 'nimbo', elements: [], appState: {}, files: {} });
  assert.ok((await tree()).pizarras.includes('PizA'));
  const esc = JSON.stringify({ ...vacia, elements: [{ id: 'x' }] });
  assert.equal((await call('PUT', '/api/pizarra?path=PizA', esc, true)).status, 200);
  assert.equal((await call('GET', '/api/pizarra?path=PizA')).text, esc);
  assert.ok(!(await fs.readdir(dir)).some((n) => n.endsWith('.tmp')));
  assert.equal((await call('POST', '/api/rename', { from: 'PizA', to: 'PizB', tipo: 'pizarra' })).status, 200);
  assert.deepEqual((await tree()).pizarras.filter((n) => n.startsWith('Piz')), ['PizB']);
  assert.equal((await call('POST', '/api/delete', { path: 'PizB', tipo: 'pizarra' })).status, 200);
  assert.ok((await fs.readdir(path.join(dir, '.papelera'))).some((n) => n.endsWith('-PizB.excalidraw')));
  assert.equal((await call('PUT', '/api/pizarra?path=PizB', esc, true)).status, 404); // borrada: no resucita
});

test('pizarras: PUT con JSON inválido o que no es Excalidraw => 400', async () => {
  await create('pizarra', 'PizC');
  for (const malo of ['no es json', '{"type":"otra"}', '[]', 'null']) assert.equal((await call('PUT', '/api/pizarra?path=PizC', malo, true)).status, 400, malo);
  assert.equal(JSON.parse((await call('GET', '/api/pizarra?path=PizC')).text).type, 'excalidraw'); // intacta
});

test('colisión de nombre entre nota, pizarra y carpeta', async () => {
  assert.equal((await create('nota', 'Col')).status, 200);
  assert.equal((await create('pizarra', 'Col')).status, 409);
  assert.equal((await create('carpeta', 'Col')).status, 409);
  assert.equal((await create('pizarra', 'Col2')).status, 200);
  assert.equal((await create('nota', 'Col2')).status, 409);
  assert.equal((await create('carpeta', 'Col2')).status, 409);
  assert.equal((await create('carpeta', 'Col3')).status, 200);
  assert.equal((await create('pizarra', 'Col3')).status, 409);
  assert.equal((await call('POST', '/api/rename', { from: 'Col2', to: 'Col', tipo: 'pizarra' })).status, 409);
  assert.equal((await call('POST', '/api/rename', { from: 'Col3', to: 'Col2', tipo: 'carpeta' })).status, 409);
});

test('compatibilidad nota:true y tipo no válido', async () => {
  await create('nota', 'Vieja');
  assert.equal((await call('POST', '/api/rename', { from: 'Vieja', to: 'Vieja2', nota: true })).status, 200);
  assert.equal((await call('POST', '/api/delete', { path: 'Vieja2', nota: true })).status, 200);
  assert.equal((await call('POST', '/api/delete', { path: 'Col', tipo: 'otra' })).status, 400);
});

test('/api/info da el nombre de la bóveda', async () => {
  assert.deepEqual(JSON.parse((await call('GET', '/api/info')).text), { nombre: path.basename(dir) });
});

test('PDF: sale en el árbol, se sirve y solo admite .pdf', async () => {
  await fs.writeFile(path.join(dir, 'Tema 1.PDF'), '%PDF-1.4');
  assert.deepEqual((await tree()).pdfs, ['Tema 1.PDF']);
  const r = await fetch(base + '/api/pdf?path=' + encodeURIComponent('Tema 1.PDF'));
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(await r.text(), '%PDF-1.4');
  assert.equal((await call('GET', '/api/pdf?path=Mates')).status, 400);
  assert.equal((await call('GET', '/api/pdf?path=..%2Fx.pdf')).status, 400);
  assert.equal((await call('POST', '/api/rename', { from: 'Tema 1.PDF', to: 'Tema 1.html', tipo: 'pdf' })).status, 400);
  assert.equal((await create('pdf', 'nuevo.pdf')).status, 400);
});
