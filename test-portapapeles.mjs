import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from './public/esquema-modelo.js';

// Pizarra con 3 nodos: a -> b (interna) y b -> c (sale de la selección)
function pizarra() {
  const m = M.crear();
  const a = m.nodos[0], b = M.nuevoNodo(m, 300, 0, 'B'), c = M.nuevoNodo(m, 600, 0, 'C');
  M.conectar(m, a.id, b.id); M.conectar(m, b.id, c.id);
  return { m, a, b, c };
}

test('copiar: solo lo seleccionado y las flechas internas', () => {
  const { m, a, b } = pizarra();
  const d = M.copiar(m, [a.id, b.id]);
  assert.equal(d.v, 1);
  assert.deepEqual(d.nodos.map(n => n.id), [a.id, b.id]);
  assert.equal(d.flechas.length, 1);
  d.nodos[0].texto = 'x';
  assert.notEqual(m.nodos[0].texto, 'x'); // copia profunda
});

test('pegar: ids nuevos, desplazamiento y flechas reasignadas', () => {
  const { m, a, b } = pizarra();
  const antes = m.nodos.length;
  const ids = M.pegar(m, M.copiar(m, [a.id, b.id]), 10, 20);
  assert.equal(ids.length, 2);
  assert.equal(m.nodos.length, antes + 2);
  const nuevo = m.nodos.find(n => n.id === ids[0]);
  assert.equal(nuevo.x, a.x + 10);
  assert.equal(nuevo.y, a.y + 20);
  const f = m.flechas.at(-1);
  assert.deepEqual([f.de, f.a], ids);
});

test('pegar dos veces no repite ids', () => {
  const { m, a, b } = pizarra();
  const d = M.copiar(m, [a.id, b.id]);
  M.pegar(m, d, 24, 24); M.pegar(m, d, 48, 48);
  const todos = [...m.nodos, ...m.flechas].map(o => o.id);
  assert.equal(new Set(todos).size, todos.length);
});

test('pegar: datos malformados se ignoran y los inválidos se normalizan', () => {
  const { m } = pizarra();
  const n = m.nodos.length;
  for (const x of [null, undefined, 'hola', 5, {}, { nodos: 'x' }]) assert.deepEqual(M.pegar(m, x, 1, 1), []);
  assert.equal(m.nodos.length, n);
  const ids = M.pegar(m, { nodos: [{ id: 'n9', forma: 'hackeo', color: 'rojo', html: '<script>x</script>' }, null], flechas: [{ id: 'f9', de: 'n9', a: 'n77' }, 7] });
  assert.equal(ids.length, 1);
  const p = m.nodos.find(o => o.id === ids[0]);
  assert.equal(p.forma, 'rect');
  assert.equal(p.color, '#FFFFFF');
  assert.ok(!p.html.includes('script'));
  assert.equal(m.flechas.length, 2); // las de antes; la colgante se descarta
});
