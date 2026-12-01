// Actualizaciones sin firma: consulta la última release de GitHub y, si el usuario acepta, descarga el .zip y sustituye la app.
import { app, dialog, shell } from 'electron';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { elegirAsset, esMasNueva, sumaSha256, urlPermitida } from './actualizar-logica.mjs';

const exec = promisify(execFile);
const sinRed = (ms) => AbortSignal.timeout(ms);

function repo() {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')).repository;
    const m = /(?:github:|github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(typeof r === 'string' ? r : r?.url ?? '');
    return m?.[1] ?? null;
  } catch { return null; }
}

async function ultimaRelease(r) {
  const res = await fetch(`https://api.github.com/repos/${r}/releases/latest`, { headers: { 'User-Agent': 'Nimbo', Accept: 'application/vnd.github+json' }, signal: sinRed(10000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

// Descarga a `destino` comprobando tamaño y SHA-256 (obligatorio).
async function descargar(asset, destino, progreso) {
  if (!urlPermitida(asset.browser_download_url)) throw new Error('URL de descarga no permitida.');
  const res = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Nimbo' }, redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error('Descarga fallida (HTTP ' + res.status + ').');
  if (!urlPermitida(res.url)) throw new Error('La descarga acabó en un sitio no permitido.');
  const hash = crypto.createHash('sha256'), out = fs.createWriteStream(destino);
  let n = 0;
  try {
    for await (const trozo of res.body) {
      hash.update(trozo); n += trozo.length;
      if (!out.write(trozo)) await new Promise((l) => out.once('drain', l));
      if (asset.size) progreso(n / asset.size);
    }
  } finally { await new Promise((l) => out.end(l)); }
  if (asset.size && n !== asset.size) throw new Error('El tamaño descargado no coincide.');
  const esperado = sumaSha256(asset.digest);
  if (!esperado) throw new Error('La actualización no trae suma SHA-256; no se instala.');
  if (hash.digest('hex') !== esperado) throw new Error('La suma SHA-256 no coincide.');
}

async function instalarMac(nuevoDir) {
  const actual = path.resolve(process.execPath, '../../..');
  if (!actual.endsWith('.app')) throw new Error('No se encuentra el paquete de la app.');
  fs.accessSync(path.dirname(actual), fs.constants.W_OK);
  const nuevo = path.join(nuevoDir, path.basename(actual));
  const nombre = fs.readdirSync(nuevoDir).find((f) => f.endsWith('.app'));
  const origen = fs.existsSync(nuevo) ? nuevo : nombre && path.join(nuevoDir, nombre);
  if (!origen) throw new Error('El archivo descargado no contiene la app.');
  const viejo = path.join(nuevoDir, 'anterior.app');
  fs.renameSync(actual, viejo);
  try {
    try { fs.renameSync(origen, actual); } catch { await exec('ditto', [origen, actual]); } // otro volumen
  } catch (e) {
    fs.rmSync(actual, { recursive: true, force: true });
    fs.renameSync(viejo, actual); // restaura la versión que funcionaba
    throw e;
  }
}

function instalarWin(nuevoDir) {
  const carpeta = path.dirname(process.execPath), exe = path.basename(process.execPath);
  const raiz = [nuevoDir, ...fs.readdirSync(nuevoDir).map((f) => path.join(nuevoDir, f))].find((d) => fs.existsSync(path.join(d, exe)));
  if (!raiz) throw new Error('El archivo descargado no contiene la app.');
  fs.accessSync(carpeta, fs.constants.W_OK);
  const cmd = path.join(nuevoDir, 'actualizar.cmd');
  // robocopy sin /MIR: si la app está suelta en una carpeta del usuario no se borra nada más. Códigos < 8 = éxito.
  fs.writeFileSync(cmd, [
    '@echo off',
    `:espera`, `tasklist /FI "PID eq ${process.pid}" 2>nul | find "${process.pid}" >nul`, `if not errorlevel 1 (timeout /t 1 /nobreak >nul & goto espera)`,
    `robocopy "${raiz}" "${carpeta}" /E /R:5 /W:1 >nul`,
    `start "" "${path.join(carpeta, exe)}"`, '',
  ].join('\r\n'));
  spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

async function actualizar(win, asset, release) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbo-act-'));
  try {
    try { await win.webContents.executeJavaScript('window.guardarYa?.()'); } catch { /* sin nada pendiente */ }
    const zip = path.join(dir, 'app.zip'), nuevoDir = path.join(dir, 'nuevo');
    fs.mkdirSync(nuevoDir);
    await descargar(asset, zip, (p) => win.setProgressBar(p));
    win.setProgressBar(-1);
    if (process.platform === 'darwin') await exec('ditto', ['-x', '-k', zip, nuevoDir]);
    else await exec('tar', ['-xf', zip, '-C', nuevoDir]);
    fs.rmSync(zip);
    if (process.platform === 'darwin') { await instalarMac(nuevoDir); app.relaunch(); app.exit(0); }
    else { instalarWin(nuevoDir); app.exit(0); }
  } catch (e) {
    win.setProgressBar(-1);
    fs.rmSync(dir, { recursive: true, force: true });
    const r = await dialog.showMessageBox(win, { type: 'error', message: 'No se pudo actualizar', detail: String(e?.message ?? e) + '\n\nTu versión actual sigue intacta.', buttons: ['Abrir la página de la versión', 'Cerrar'], defaultId: 0, cancelId: 1 });
    if (r.response === 0) shell.openExternal(release.html_url?.startsWith('https://github.com/') ? release.html_url : 'https://github.com');
  }
}

// avisar = true: acción manual del menú, también dice si ya está al día o si falla.
export async function buscarActualizacion(win, avisar = false) {
  if (!app.isPackaged) return; // en desarrollo sustituiría el propio Electron
  try {
    const r = repo();
    if (!r) throw new Error('Sin repositorio configurado.');
    const release = await ultimaRelease(r);
    const asset = esMasNueva(release.tag_name, app.getVersion()) ? elegirAsset(release.assets, process.platform, process.arch) : null;
    if (!asset) {
      if (avisar && win) dialog.showMessageBox(win, { message: 'Nimbo está al día', detail: `Tienes la ${app.getVersion()}.` });
      return;
    }
    const notas = String(release.body ?? '').trim().slice(0, 600);
    const { response } = await dialog.showMessageBox(win, {
      message: `Hay una versión nueva de Nimbo (${release.tag_name.replace(/^v/, '')})`,
      detail: `Tienes la ${app.getVersion()}.` + (notas ? `\n\n${notas}` : ''),
      buttons: ['Actualizar', 'Más tarde'], defaultId: 0, cancelId: 1,
    });
    if (response === 0) await actualizar(win, asset, release);
  } catch (e) {
    if (avisar && win) dialog.showMessageBox(win, { type: 'warning', message: 'No se pudo comprobar si hay versión nueva', detail: String(e?.message ?? e) });
  }
}
