import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from './public/esquema-modelo.js';

const solapa = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + M.altoNodo(b) && b.y < a.y + M.altoNodo(a);

test('crear: una tarjeta central', () => {
  const m = M.crear();
  assert.equal(m.nodos.length, 1);
  assert.equal(m.nodos[0].texto, 'Idea principal');
});

test('hijo: a la derecha, rama sin punta, sin solapar hermanos', () => {
  const m = M.crear(), p = m.nodos[0];
  const hs = [M.hijo(m, p.id), M.hijo(m, p.id), M.hijo(m, p.id)];
  hs.forEach(h => assert.ok(h.x > p.x + p.w));
  assert.ok(hs[1].y > hs[0].y && hs[2].y > hs[1].y);
  for (const a of m.nodos) for (const b of m.nodos) if (a !== b) assert.ok(!solapa(a, b));
  assert.equal(m.flechas.length, 3);
  assert.ok(m.flechas.every(f => f.punta === 'ninguna' && f.de === p.id));
});

test('hermano: debajo, mismo padre, sin solapar', () => {
  const m = M.crear(), h = M.hijo(m, m.nodos[0].id);
  const o = M.hermano(m, h.id);
  assert.ok(o.y > h.y);
  assert.equal(M.padre(m, o.id), m.nodos[0].id);
  assert.ok(!solapa(h, o));
});

test('conectar: sin duplicados ni autoconexión', () => {
  const m = M.crear(), a = m.nodos[0], b = M.nuevoNodo(m, 300, 0);
  assert.ok(M.conectar(m, a.id, b.id));
  assert.equal(M.conectar(m, a.id, b.id), null);
  assert.equal(M.conectar(m, a.id, a.id), null);
  assert.equal(m.flechas.length, 1);
});

test('borrar: en cascada', () => {
  const m = M.crear(), h = M.hijo(m, m.nodos[0].id);
  M.borrar(m, [h.id]);
  assert.equal(m.nodos.length, 1);
  assert.equal(m.flechas.length, 0);
});

test('mover y duplicar', () => {
  const m = M.crear(), h = M.hijo(m, m.nodos[0].id), x = h.x;
  M.mover(m, [h.id], 10, -5);
  assert.equal(h.x, x + 10);
  const nuevos = M.duplicar(m, m.nodos.map(n => n.id));
  assert.equal(nuevos.length, 2);
  assert.equal(m.flechas.length, 2);
});

test('puntoBorde: corta el borde del rectángulo', () => {
  const n = { x: 0, y: 0, w: 100, h: 40 };
  assert.deepEqual(M.puntoBorde(n, 500, 20), { x: 100, y: 20 });
  assert.deepEqual(M.puntoBorde(n, 50, -500), { x: 50, y: 0 });
  const d = M.puntoBorde(n, 300, 120);
  assert.ok(Math.abs(d.x - 50 - 50 * 0.5) < 1e-9 || d.y === 40);
});

test('normalizar: datos rotos devuelven un esquema válido', () => {
  assert.equal(M.normalizar('no es json').nodos.length, 1);
  const m = M.normalizar({ nodos: [{ id: 'n1', color: 'rojo<script>' }], flechas: [{ id: 'f1', de: 'n1', a: 'zz' }] });
  assert.equal(m.nodos[0].color, '#FFFFFF');
  assert.equal(m.flechas.length, 0);
});

test('normalizar: un JSON con el formato viejo recibe los valores por defecto', () => {
  const m = M.normalizar({ nodos: [{ id: 'n1', x: 1, y: 2, w: 120, texto: 'a', color: '#FFF3B0', forma: 'nota', b: true }, { id: 'n2', texto: 'b' }], flechas: [{ id: 'f1', de: 'n1', a: 'n2' }] });
  const n = m.nodos[0];
  assert.deepEqual([n.fs, n.b, n.i, n.u, n.tc, n.borde, n.ba, n.al, n.h, n.auto, n.w, n.forma], [14, true, false, false, '#1C1B19', null, 1, 'izq', null, true, 120, 'nota']);
  assert.equal(m.nodos[1].fs, 14);
  assert.equal(m.flechas[0].g, 1.75);
});

test('estilar: valida, limita y descarta', () => {
  const m = M.crear(), n = m.nodos[0], o = M.hijo(m, n.id), f = m.flechas[0];
  M.estilar(m, [n.id, f.id], { fs: 999, tc: '#ff0000', color: 'transparente', b: 'si', al: 'centro', forma: 'rombo', borde: 'ninguno', ba: 0, g: 9, punta: 'fin', raro: 1 });
  assert.equal(n.fs, 200); assert.equal(n.tc, '#ff0000'); assert.equal(n.color, 'transparente');
  assert.equal(n.b, false); assert.equal(n.al, 'centro'); assert.equal(n.forma, 'rombo'); assert.equal(n.borde, 'ninguno'); assert.equal(n.ba, 1);
  assert.equal(f.g, 6); assert.equal(f.punta, 'fin'); assert.ok(!('raro' in n));
  assert.equal(o.fs, 14);
  M.estilar(m, [n.id], { fs: 'abc', tc: 'rojo', color: 'rojo', forma: 'x' });
  assert.equal(n.fs, 200); assert.equal(n.tc, '#ff0000'); assert.equal(n.color, 'transparente'); assert.equal(n.forma, 'rombo');
  M.estilar(m, [f.id], { color: '#1D4ED8', estilo: 'raya' });
  assert.equal(f.color, '#1D4ED8'); assert.equal(f.estilo, 'continua');
});

test('redimensionar: respeta mínimos y máximos y fija el ancho', () => {
  const m = M.crear(), n = m.nodos[0];
  M.redimensionar(m, n.id, 10, 5);
  assert.deepEqual([n.w, n.h, n.auto], [60, 32, false]);
  M.redimensionar(m, n.id, 5000, 5000);
  assert.deepEqual([n.w, n.h], [1200, 900]);
  M.redimensionar(m, n.id, 300, 100);
  assert.deepEqual([n.w, n.h], [300, 100]);
  M.estilar(m, [n.id], { fs: 30 });
  assert.equal(n.w, Math.round(300 * 30 / 14)); // ancho fijo: crece con la letra, no se reajusta al texto
});

test('altoNodo: crece con fs grande, con h fijo y con ancho pequeño', () => {
  const n = { texto: 'Una frase algo larga para varias líneas', w: 120, fs: 14 };
  const a = M.altoNodo(n);
  assert.ok(M.altoNodo({ ...n, fs: 40 }) > a * 2);
  assert.equal(M.altoNodo({ ...n, h: 500 }), 500);
  assert.equal(M.altoNodo({ ...n, h: 32 }), a);
  assert.ok(M.altoNodo({ ...n, forma: 'rombo' }) > a);
  assert.ok(M.anchoPara('hola mundo', 30) > M.anchoPara('hola mundo', 14));
  assert.equal(M.anchoPara('x'.repeat(60), 14), M.W_MAX); // letra normal: el tope de siempre
  assert.ok(M.anchoPara('palabra', 200) > M.W_MAX && M.anchoPara('palabra', 200) >= 7 * 7.4 * 200 / 14); // letra grande: cabe
  assert.equal(M.anchoPara('x'.repeat(50), 200), M.LIM.w[1]); // sin pasar del máximo
});

test('limpiarHtml: solo b, i, u, s y br, sin atributos', () => {
  assert.equal(M.limpiarHtml('hola <b>mundo</b>'), 'hola <b>mundo</b>');
  assert.equal(M.limpiarHtml('<strong>a</strong><em>b</em><strike>c</strike>'), '<b>a</b><i>b</i><s>c</s>');
  assert.equal(M.limpiarHtml('<b onclick="x()">a</b><img src=x onerror=alert(1)><script>y</script>'), '<b>a</b>y');
  assert.equal(M.limpiarHtml('<span style="font-weight:bold">a</span>'), ''); // sin formato que guardar: texto plano
  assert.equal(M.limpiarHtml('a<br>b<br>'), ''); // solo saltos: texto plano
  assert.equal(M.limpiarHtml('<b>a</b><br>b<br>'), '<b>a</b><br>b');
  assert.equal(M.limpiarHtml('<b>1 < 2</b> <img alt=">" onerror=x>'), '<b>1 &lt; 2</b> " onerror=x&gt;');
  assert.equal(M.limpiarHtml(null), '');
});

test('normalizar: limpia el html de las tarjetas y lo conserva al duplicar', () => {
  const m = M.normalizar({ nodos: [{ id: 'n1', texto: 'ab', html: '<b>a</b><iframe src=x></iframe>b' }], flechas: [] });
  assert.equal(m.nodos[0].html, '<b>a</b>b');
  assert.equal(M.normalizar({ nodos: [{ id: 'n1', texto: 'a' }], flechas: [] }).nodos[0].html, '');
  const [id] = M.duplicar(m, ['n1']);
  assert.equal(m.nodos.find(n => n.id === id).html, '<b>a</b>b');
});

test('círculo de BPMN: forma válida y siempre tan alto como ancho', () => {
  const m = M.crear(), n = M.nuevoNodo(m, 0, 0);
  M.estilar(m, [n.id], { forma: 'circulo' });
  assert.equal(n.forma, 'circulo');
  assert.equal(M.altoNodo(n), n.w);
  assert.equal(M.normalizar({ nodos: [{ id: 'n1', texto: 'Fin', forma: 'circulo' }], flechas: [] }).nodos[0].forma, 'circulo');
});

test('estilar: elegir la misma forma no resetea el tamaño manual', () => {
  const m = M.crear(), n = M.nuevoNodo(m, 0, 0);
  M.estilar(m, [n.id], { forma: 'rombo' }); M.redimensionar(m, n.id, 300, 200);
  M.estilar(m, [n.id], { forma: 'rombo' });
  assert.deepEqual([n.w, n.h], [300, 200]);
  M.estilar(m, [n.id], { forma: 'rect' });
  assert.notDeepEqual([n.w, n.h], [300, 200]);
});

test('texto suelto: forma válida que se conserva al normalizar', () => {
  const m = M.crear(), n = M.nuevoNodo(m, 0, 0, 'nota al margen');
  M.estilar(m, [n.id], { forma: 'texto' });
  assert.equal(n.forma, 'texto');
  assert.equal(M.normalizar(JSON.parse(JSON.stringify(m))).nodos.find(x => x.id === n.id).forma, 'texto');
});

test('hexDe: código de color escrito a mano', () => {
  assert.equal(M.hexDe('#1D4ED8'), '#1d4ed8');
  assert.equal(M.hexDe(' 1d4ed8 '), '#1d4ed8');
  assert.equal(M.hexDe('#abc'), '#aabbcc');
  for (const malo of ['', '#12345', '#ggg000', 'rojo', '#1234567', 'rgb(1,2,3)']) assert.equal(M.hexDe(malo), null);
});

test('limpiarHtml: tamaño por palabras con <span> en px', () => {
  assert.equal(M.limpiarHtml('a <span style="font-size: 20px;">b</span>'), 'a <span style="font-size:20px">b</span>');
  assert.equal(M.limpiarHtml('<span style="font-size:20px" onclick="x()">b</span>'), '<span style="font-size:20px">b</span>');
  assert.equal(M.limpiarHtml('<span style="color:red">a</span>b'), ''); // span sin tamaño: fuera y su cierre también
  assert.equal(M.limpiarHtml('<span style="font-size:300px">a</span>'), ''); // fuera de LIM.fs
  assert.equal(M.limpiarHtml('<span style="font-size:200px">a</span>'), '<span style="font-size:200px">a</span>');
  assert.equal(M.limpiarHtml('<span style="color:red"><span style="font-size:18px">a</span></span>'), '<span style="font-size:18px">a</span>');
  assert.equal(M.limpiarHtml('<b><span style="font-size:18px">a</span></b>'), '<b><span style="font-size:18px">a</span></b>');
});

test('ajustarAncho: una palabra más grande ensancha la tarjeta', () => {
  const n = { texto: 'uno dos tres', html: '', fs: 14, b: false, forma: 'rect', auto: true };
  const base = M.ajustarAncho(n).w;
  n.html = 'uno dos <span style="font-size:24px">tres</span>';
  assert.ok(M.ajustarAncho(n).w > base);
});

test('flechas rectas o curvas: curva por defecto y se valida el tipo', () => {
  const m = M.crear(), a = M.nuevoNodo(m, 0, 0, 'a'), b = M.nuevoNodo(m, 300, 0, 'b'), f = M.conectar(m, a.id, b.id);
  assert.equal(f.tipo, 'curva');
  M.estilar(m, [f.id], { tipo: 'recta' }); assert.equal(f.tipo, 'recta');
  M.estilar(m, [f.id], { tipo: 'zigzag' }); assert.equal(f.tipo, 'recta');
  const n = M.normalizar(JSON.parse(JSON.stringify(m)));
  assert.equal(n.flechas[0].tipo, 'recta');
  assert.equal(M.normalizar({ nodos: [{ id: 'n1' }, { id: 'n2' }], flechas: [{ id: 'f1', de: 'n1', a: 'n2' }] }).flechas[0].tipo, 'curva');
});

test('formas nuevas: tamaño fijo por forma y texto centrado; el texto suelto mide lo suyo', () => {
  const m = M.crear(), n = M.nuevoNodo(m, 0, 0, 'un texto bastante largo que antes ensanchaba la tarjeta');
  assert.deepEqual([n.w, n.h, n.auto, n.al], [...M.TAM_FORMA.rect, false, 'centro']);
  assert.equal(M.altoNodo(n), M.TAM_FORMA.rect[1]); // no crece con el texto
  M.estilar(m, [n.id], { forma: 'rombo' }); assert.deepEqual([n.w, n.h], M.TAM_FORMA.rombo);
  M.estilar(m, [n.id], { forma: 'circulo' }); assert.equal(M.altoNodo(n), n.w);
  M.estilar(m, [n.id], { forma: 'texto' }); assert.equal(n.auto, true); assert.equal(n.h, null);
  const h = M.hijo(m, m.nodos[0].id); assert.deepEqual([h.w, h.h, h.auto], [m.nodos[0].w, m.nodos[0].h, m.nodos[0].auto]); // hereda el tamaño
});

test('flechas desde un punto concreto: lado de salida y de llegada', () => {
  const c = { x: 0, y: 0, w: 100, h: 50 };
  assert.deepEqual(M.puntoLado(c, 'r'), { x: 100, y: 25 });
  assert.equal(M.ladoMasCercano(c, 50, -10), 't'); assert.equal(M.ladoMasCercano(c, 95, 30), 'r');
  const m = M.crear(), a = M.nuevoNodo(m, 0, 0, 'a'), b = M.nuevoNodo(m, 300, 0, 'b');
  const f = M.conectar(m, a.id, b.id, 'fin', 'b', 't');
  assert.deepEqual([f.desde, f.hasta], ['b', 't']);
  const g = M.conectar(m, b.id, a.id, 'fin', 'x', undefined); assert.ok(!('desde' in g) && !('hasta' in g)); // inválido = automático
  const n = M.normalizar(JSON.parse(JSON.stringify(m)));
  assert.deepEqual([n.flechas[0].desde, n.flechas[0].hasta], ['b', 't']);
  assert.equal(M.normalizar({ nodos: [{ id: 'n1' }, { id: 'n2' }], flechas: [{ id: 'f1', de: 'n1', a: 'n2', desde: 'arriba' }] }).flechas[0].desde, undefined);
});

test('estilar: una forma de tamaño fijo crece y mengua con su letra', () => {
  const m = M.crear(), n = m.nodos[0]; M.tamFijo(n); const [w, h] = [n.w, n.h];
  M.estilar(m, [n.id], { fs: 28 }); assert.deepEqual([n.w, n.h], [w * 2, h * 2]);
  M.estilar(m, [n.id], { fs: 14 }); assert.deepEqual([n.w, n.h], [w, h]);
  M.estilar(m, [n.id], { fs: 200 }); assert.ok(n.w <= M.LIM.w[1] && n.h <= M.LIM.h[1]);
});

test('normalizar: ajuste izq/der se conserva, lo raro vuelve a grande y la pequeña no pasa de 480', () => {
  const base = M.crear();
  assert.equal(M.normalizar({ ...base, ajuste: 'izq' }).ajuste, 'izq');
  assert.equal(M.normalizar({ ...base, ajuste: 'der' }).ajuste, 'der');
  assert.equal(M.normalizar({ ...base, ajuste: 'centro' }).ajuste, null);
  assert.equal(M.normalizar({ ...base, alto: 900 }).alto, 900);
  assert.equal(M.normalizar({ ...base, ajuste: 'izq', alto: 900 }).alto, M.ALTO_MAX_PEQ);
});
