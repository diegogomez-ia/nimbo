import test from 'node:test';
import assert from 'node:assert/strict';
import { esMasNueva, elegirAsset, sumaSha256, urlPermitida } from './electron/actualizar-logica.mjs';

test('esMasNueva', () => {
  assert.equal(esMasNueva('v0.2.1', '0.2.0'), true);
  assert.equal(esMasNueva('0.10.0', '0.9.9'), true);
  assert.equal(esMasNueva('v1.0.0', '0.99.99'), true);
  assert.equal(esMasNueva('v0.2.0', '0.2.0'), false);
  assert.equal(esMasNueva('v0.1.9', '0.2.0'), false);
  assert.equal(esMasNueva('v0.3.0-beta', '0.2.0'), false);
  assert.equal(esMasNueva('latest', '0.2.0'), false);
  assert.equal(esMasNueva(undefined, '0.2.0'), false);
});

test('elegirAsset', () => {
  const assets = [{ name: 'Nimbo-0.2.0-arm64.dmg' }, { name: 'Nimbo-0.2.0-arm64-mac.zip' }, { name: 'Nimbo-0.2.0-win.zip' }];
  assert.equal(elegirAsset(assets, 'darwin', 'arm64').name, 'Nimbo-0.2.0-arm64-mac.zip');
  assert.equal(elegirAsset(assets, 'win32', 'x64').name, 'Nimbo-0.2.0-win.zip');
  assert.equal(elegirAsset(assets, 'darwin', 'x64'), null);
  assert.equal(elegirAsset(assets, 'linux', 'x64'), null);
  assert.equal(elegirAsset([], 'win32', 'x64'), null);
  assert.equal(elegirAsset(undefined, 'win32', 'x64'), null);
});

test('urlPermitida', () => {
  assert.equal(urlPermitida('https://github.com/a/b/releases/download/v1/x.zip'), true);
  assert.equal(urlPermitida('https://objects.githubusercontent.com/x'), true);
  assert.equal(urlPermitida('https://release-assets.githubusercontent.com/x'), true);
  assert.equal(urlPermitida('http://github.com/x'), false);
  assert.equal(urlPermitida('https://github.com.evil.com/x'), false);
  assert.equal(urlPermitida('https://evil.com/github.com'), false);
  assert.equal(urlPermitida('nada'), false);
});

test('sumaSha256', () => {
  assert.equal(sumaSha256('sha256:' + 'AB'.repeat(32)), 'ab'.repeat(32));
  for (const d of [undefined, '', 'sha256:abc', 'md5:' + 'a'.repeat(32), 'sha256:' + 'g'.repeat(64)]) assert.equal(sumaSha256(d), null);
});
