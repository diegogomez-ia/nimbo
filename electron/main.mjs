// App de escritorio: arranca el mismo servidor local (server.mjs) en un puerto libre y lo abre en una ventana propia.
// La primera vez pregunta dónde guardar los apuntes (como la «bóveda» de Obsidian) y lo recuerda en config.json.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buscarActualizacion } from './actualizar.mjs';
import { anadir, limpiar, permitida } from './bovedas-logica.mjs';
import { fondoVentana, fuenteTema, temaValido } from './tema-logica.mjs';

const bloqueo = app.requestSingleInstanceLock(); // una sola ventana de la app: dos a la vez se pisarían al guardar
if (!bloqueo) app.quit(); // la segunda instancia no arranca nada más (ver whenReady)

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const configRuta = () => path.join(app.getPath('userData'), 'config.json');
const leerConfig = () => { try { return JSON.parse(fs.readFileSync(configRuta(), 'utf8')); } catch { return {}; } };
const guardarConfig = (c) => { fs.mkdirSync(path.dirname(configRuta()), { recursive: true }); fs.writeFileSync(configRuta(), JSON.stringify(c, null, 2)); };
const esCarpeta = (r) => { try { return fs.statSync(r).isDirectory(); } catch { return false; } };
// Bóvedas conocidas (config.bovedas): únicas y existentes; la actual siempre entra.
const bovedas = () => limpiar(anadir(Array.isArray(leerConfig().bovedas) ? leerConfig().bovedas : [], leerConfig().carpeta), esCarpeta);
// Tema nativo (barra de título, menús, diálogos y prefers-color-scheme) a juego con el de la app; sin elección, el del sistema.
const aplicarTema = () => { nativeTheme.themeSource = fuenteTema(leerConfig().tema); };
const fondo = () => fondoVentana(leerConfig().tema, nativeTheme.shouldUseDarkColors);
const externo = (u) => /^(https?|mailto):/i.test(u);

let win = null, URL_APP = null, saliendo = false, ACTUAL = null; // ACTUAL: bóveda abierta (process.env.APUNTES_DIR se borra al reiniciar)
app.on('before-quit', () => { saliendo = true; });

// Carpeta de apuntes: APUNTES_DIR (pruebas y desarrollo) > la guardada > pantalla de bienvenida.
function carpeta() {
  if (process.env.APUNTES_DIR) return Promise.resolve(process.env.APUNTES_DIR);
  const c = leerConfig().carpeta;
  return esCarpeta(c) ? Promise.resolve(c) : bienvenida();
}

function bienvenida() {
  return new Promise((listo) => {
    let elegida = null;
    const w = new BrowserWindow({ width: 560, height: 520, resizable: false, title: 'Nimbo', backgroundColor: fondo(), webPreferences: { sandbox: true, preload: path.join(AQUI, 'preload.cjs') } });
    const deAqui = (e) => e.sender === w.webContents; // solo responde a la ventana de bienvenida
    const usar = (r) => { elegida = r; guardarConfig({ ...leerConfig(), carpeta: r, bovedas: anadir(bovedas(), r) }); w.close(); };
    const elegirDir = async (titulo) => { const r = await dialog.showOpenDialog(w, { title: titulo, properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; };
    ipcMain.handle('documentos', (e) => (deAqui(e) ? app.getPath('documents') : null));
    ipcMain.handle('ubicacion', (e) => (deAqui(e) ? elegirDir('Dónde crear la carpeta de apuntes') : null));
    ipcMain.handle('abrir', async (e) => { if (!deAqui(e)) return null; const r = await elegirDir('Elige la carpeta de tus apuntes'); if (r) usar(r); return r; });
    ipcMain.handle('crear', (e, padre, nombre) => {
      if (!deAqui(e)) return { error: 'No permitido.' };
      const n = String(nombre ?? '').trim();
      if (!n || n.length > 100 || n.startsWith('.') || /[/\\:\0]/.test(n)) return { error: 'Pon un nombre sin barras ni dos puntos, y que no empiece por punto.' };
      if (!esCarpeta(padre)) return { error: 'No encuentro la ubicación elegida.' };
      const r = path.join(padre, n);
      try { fs.mkdirSync(r, { recursive: true }); } catch (err) { return { error: 'No se pudo crear la carpeta: ' + err.message }; }
      usar(r); return { ruta: r };
    });
    w.on('closed', () => {
      ['documentos', 'ubicacion', 'abrir', 'crear'].forEach((c) => ipcMain.removeHandler(c));
      if (elegida) listo(elegida); else app.quit(); // cerrada sin elegir: no hay nada que abrir
    });
    w.loadFile(path.join(AQUI, 'bienvenida.html'));
  });
}

function crear() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 720, minHeight: 480, title: 'Nimbo', backgroundColor: fondo(), webPreferences: { sandbox: true, plugins: true, preload: path.join(AQUI, 'preload-app.cjs') } });
  // Los enlaces de las notas se abren en el navegador, nunca dentro de la app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (externo(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(URL_APP)) { e.preventDefault(); if (externo(url)) shell.openExternal(url); } });
  // Antes de cerrar (también con ⌘Q) se guarda lo pendiente: el autoguardado espera 0,6 s tras cada cambio.
  let listo = false;
  win.on('close', async (e) => {
    if (listo) return;
    e.preventDefault();
    let guardado;
    try { guardado = await win.webContents.executeJavaScript('window.guardarYa?.()'); } catch { /* ventana ya rota: no hay nada que guardar */ }
    if (guardado === false) { // false = el guardado falló (undefined = nada que guardar); no se pierde lo escrito sin avisar
      const r = await dialog.showMessageBox(win, { type: 'warning', message: 'No se pudo guardar la nota. ¿Cerrar igualmente y perder los cambios?', buttons: ['Cancelar', 'Cerrar sin guardar'], defaultId: 0, cancelId: 0 });
      if (r.response === 0) { saliendo = false; return; } // cancela también el ⌘Q
    }
    listo = true;
    // preventDefault cancela también el ⌘Q (y el apagado del Mac): si se estaba saliendo, se vuelve a pedir tras guardar.
    if (saliendo) app.quit(); else win.close();
  });
  win.on('closed', () => { win = null; });
  win.loadURL(URL_APP);
}

// La app reiniciada hereda el entorno: sin quitar APUNTES_DIR volvería a abrir la misma bóveda en vez de la guardada.
function reiniciar() { delete process.env.APUNTES_DIR; app.relaunch(); app.quit(); }
// Otra bóveda: se olvida la carpeta actual (sigue en la lista) y se reinicia la app, que vuelve a la bienvenida.
function cambiarCarpeta() {
  const c = leerConfig(); delete c.carpeta; guardarConfig({ ...c, bovedas: bovedas() });
  reiniciar();
}
// Elegir una de la lista: se guarda y se reinicia (el cierre guarda lo pendiente con guardarYa).
function abrirBoveda(ruta) {
  if (!permitida(bovedas(), ruta) || !esCarpeta(ruta) || ruta === ACTUAL) return;
  guardarConfig({ ...leerConfig(), carpeta: ruta, bovedas: bovedas() });
  reiniciar();
}
const submenuBovedas = () => [...bovedas().map((r) => ({ label: path.basename(r), type: 'radio', checked: r === ACTUAL, click: () => abrirBoveda(r) })), { type: 'separator' }, { label: 'Abrir o crear otra bóveda…', click: cambiarCarpeta }];
const menu = () => Menu.buildFromTemplate([
  ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
  { label: 'Archivo', submenu: [{ label: 'Bóveda', submenu: submenuBovedas() }, { label: 'Buscar actualizaciones…', click: () => win && buscarActualizacion(win, true) }, { type: 'separator' }, { role: 'close', label: 'Cerrar ventana' }] },
  { role: 'editMenu' },
  // Ver sin recargar: ⌘R / ⇧⌘R chocan con atajos de la app y recargar podría perder lo escrito.
  { label: 'Ver', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  { role: 'windowMenu' },
]);

// Corrector en español e inglés a la vez: los términos de IA y marketing no salen en rojo.
// En macOS manda el corrector del sistema (Electron no deja elegir idiomas); ahí sirve «Añadir al diccionario» del menú.
function corrector() {
  const ses = session.defaultSession;
  if (process.platform !== 'darwin') {
    const hay = ses.availableSpellCheckerLanguages, de = (l) => hay.find((x) => x === l || x.startsWith(l + '-'));
    const langs = [de('es'), de('en')].filter(Boolean);
    if (langs.length) ses.setSpellCheckerLanguages(langs);
  }
  // Solo palabras sueltas (letras, apóstrofo o guion) y solo desde la ventana de la app
  const deLaApp = (e) => e.sender === win?.webContents;
  ipcMain.handle('tema', (e, t) => { if (!deLaApp(e) || !temaValido(t)) return; guardarConfig({ ...leerConfig(), tema: t }); aplicarTema(); });
  ipcMain.handle('bovedas', (e) => (deLaApp(e) ? { actual: ACTUAL, lista: bovedas().map((ruta) => ({ ruta, nombre: path.basename(ruta) })) } : null));
  ipcMain.handle('abrir-boveda', (e, ruta) => { if (deLaApp(e)) abrirBoveda(ruta); });
  ipcMain.handle('otra-boveda', (e) => { if (deLaApp(e)) cambiarCarpeta(); });
  ipcMain.handle('aprender', (e, p) => e.sender === win?.webContents && typeof p === 'string' && /^\p{L}[\p{L}\p{M}'’-]{0,49}$/u.test(p) && ses.addWordToSpellCheckerDictionary(p));
}

// Sin await en el nivel superior: Electron no emite «ready» hasta que este módulo termina de cargarse (se bloqueaba sin ventana).
app.whenReady().then(async () => {
  if (!bloqueo) return; // quit() no corta el módulo: sin esto la segunda instancia seguiría arrancando
  aplicarTema(); // antes de crear ninguna ventana, la bienvenida incluida
  Menu.setApplicationMenu(menu());
  corrector();
  process.env.APUNTES_DIR = ACTUAL = await carpeta(); // server.mjs fija la carpeta al importarse: tiene que ir antes
  Menu.setApplicationMenu(menu()); // ahora que se conoce la bóveda actual (marca del submenú)
  if (leerConfig().carpeta) guardarConfig({ ...leerConfig(), bovedas: bovedas() }); // la actual entra en la lista si faltaba
  process.env.APUNTES_MODELOS = path.join(app.getPath('userData'), 'modelos'); // modelos de whisper.cpp (dictado)
  process.env.PORT = '47470'; // fijo: localStorage va por origen (con puerto) y con uno al azar se perdían las preferencias en cada arranque
  const { server } = await import('../server.mjs');
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  URL_APP = `http://127.0.0.1:${server.address().port}`;
  crear();
  setTimeout(() => win && buscarActualizacion(win), 4000); // una vez por arranque
});
app.on('second-instance', () => { if (!URL_APP) return; if (!win) return crear(); if (win.isMinimized()) win.restore(); win.focus(); });
app.on('activate', () => { if (URL_APP && !win) crear(); });
// Sin URL_APP aún se está cerrando la bienvenida y la ventana principal viene en camino: no salir.
app.on('window-all-closed', () => { if (URL_APP && process.platform !== 'darwin') app.quit(); });
