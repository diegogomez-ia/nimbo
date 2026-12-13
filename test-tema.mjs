import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fondoVentana, fuenteTema, temaValido } from './electron/tema-logica.mjs';

test('temaValido solo acepta claro y oscuro', () => {
  assert.equal(temaValido('claro'), true); assert.equal(temaValido('oscuro'), true);
  for (const x of ['dark', '', null, undefined, 5, {}]) assert.equal(temaValido(x), false);
});
test('fuenteTema: sin elección válida sigue al sistema', () => {
  assert.equal(fuenteTema('oscuro'), 'dark'); assert.equal(fuenteTema('claro'), 'light');
  for (const x of [undefined, 'x', null]) assert.equal(fuenteTema(x), 'system');
});
test('fondoVentana: manda la elección; sin ella, el sistema', () => {
  assert.equal(fondoVentana('oscuro', false), '#121212'); assert.equal(fondoVentana('claro', true), '#FCFCFA');
  assert.equal(fondoVentana(undefined, true), '#121212'); assert.equal(fondoVentana(undefined, false), '#FCFCFA');
});
