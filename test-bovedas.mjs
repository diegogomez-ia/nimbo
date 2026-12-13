import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anadir, limpiar, permitida } from './electron/bovedas-logica.mjs';

test('anadir no duplica ni acepta basura', () => {
  assert.deepEqual(anadir(['/a'], '/b'), ['/a', '/b']);
  assert.deepEqual(anadir(['/a'], '/a'), ['/a']);
  for (const x of ['', null, undefined, 5]) assert.deepEqual(anadir(['/a'], x), ['/a']);
});
test('limpiar quita las que ya no existen', () => {
  assert.deepEqual(limpiar(['/a', '/b', '', 3], (r) => r !== '/b'), ['/a']);
});
test('permitida solo acepta rutas de la lista', () => {
  assert.equal(permitida(['/a'], '/a'), true);
  assert.equal(permitida(['/a'], '/a/../b'), false);
  assert.equal(permitida(['/a'], undefined), false);
});
