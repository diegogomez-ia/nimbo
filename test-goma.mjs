import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cortarTrazo } from './pizarra/goma.js';

const linea = [[0, 0], [100, 0]]; // dos puntos solos: el corte tiene que caer en medio, no en un punto del trazo

test('no toca: null', () => {
  assert.equal(cortarTrazo(linea, [], [50, 30], [50, 30], 5), null);
});

test('clic en medio: dos trozos y el hueco mide lo que la goma', () => {
  const t = cortarTrazo(linea, [], [50, 0], [50, 0], 5);
  assert.equal(t.length, 2);
  assert.deepEqual(t[0].puntos[0], [0, 0]);
  assert.deepEqual(t[1].puntos.at(-1), [100, 0]);
  const fin = t[0].puntos.at(-1)[0], ini = t[1].puntos[0][0];
  assert.ok(fin < 45 && fin >= 42.5 && ini > 55 && ini <= 57.5, `hueco ${fin}–${ini}`);
  assert.deepEqual(t[0].presiones, []);
});

test('pasar por un extremo: un solo trozo', () => {
  const t = cortarTrazo(linea, [], [0, -20], [0, 20], 5);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].puntos.at(-1), [100, 0]);
});

test('tapar el trazo entero: sin trozos (se borra)', () => {
  assert.deepEqual(cortarTrazo(linea, [], [0, 0], [100, 0], 5), []);
});

test('presiones: se interpolan y van con cada punto', () => {
  const t = cortarTrazo(linea, [0, 1], [50, 0], [50, 0], 5);
  assert.equal(t[0].presiones.length, t[0].puntos.length);
  assert.ok(Math.abs(t[1].presiones[0] - t[1].puntos[0][0] / 100) < 1e-9);
});
