import { useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, MainMenu, WelcomeScreen, restore, serializeAsJSON, newElementWith, CaptureUpdateAction } from '@excalidraw/excalidraw';
import { COLORES } from '../public/esquema-modelo.js';
import { sinHeic, esHeic } from '../public/heic.js';
import { cortarTrazo } from './goma.js';
import "./pizarra.css";
import "@excalidraw/excalidraw/index.css";

const path = new URLSearchParams(location.search).get('path') || '';
const url = '/api/pizarra?path=' + encodeURIComponent(path);
const oscuro = matchMedia('(prefers-color-scheme: dark)');

// Avisa a Nimbo del tema (él lo guarda y cambia toda la app).
function avisarTema(tema) { parent.postMessage({ nimbo: 'tema', tema }, location.origin); }
// La elección global de Nimbo (mismo origen: localStorage «apuntes.tema»); sin ella, la del sistema.
function temaInicial() { let t = null; try { t = JSON.parse(localStorage.getItem('apuntes.tema')); } catch {} return t === 'oscuro' ? 'dark' : t === 'claro' ? 'light' : oscuro.matches ? 'dark' : 'light'; }
function leerBiblioteca() { try { return JSON.parse(localStorage.getItem('nimbo-biblioteca')) || []; } catch { return []; } }

// Carga el archivo y lo valida con restore. Si no se puede leer, no se abre: una pizarra vacía guardaría encima del archivo.
async function cargar() {
  const r = await fetch(url);
  if (!r.ok) throw new Error('GET ' + r.status);
  const datos = await r.json();
  const d = restore(datos, null, null);
  return { elements: d.elements, appState: { ...d.appState, theme: temaInicial() }, files: d.files || datos?.files || {}, libraryItems: leerBiblioteca(), scrollToContent: true };
}

let ultimo = null;     // JSON guardado por última vez (o el cargado)
let pendiente = null;  // última escena vista por onChange
let temporizador = null;

async function guardar() {
  clearTimeout(temporizador); temporizador = null;
  if (!pendiente) return undefined;
  const { elements, appState, files } = pendiente; pendiente = null;
  const json = serializeAsJSON(elements, appState, files, 'local');
  if (json === ultimo) return undefined;
  try {
    const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: json });
    if (!r.ok) throw new Error('PUT ' + r.status);
    ultimo = json; return true;
  } catch (e) { console.warn('pizarra: no se pudo guardar', e); pendiente ??= { elements, appState, files }; return false; }
}
window.guardarYa = guardar;

// Fila rápida de colores de trazo y fondo: se añaden un azul cobalto (con una C) y uno libre con el selector del sistema.
// Excalidraw no deja cambiar esa fila (sus listas no se exportan): los botones van al DOM y el color se aplica con su API pública.
const COBALTO = '#2448e0';
let excali = null;
globalThis.nimboHeic = sinHeic; // despues.mjs lo llama donde Excalidraw recibe cada imagen

// Modo oscuro sin aclarar colores. Excalidraw oscurece con un filtro que invierte todo el lienzo (pizarra.css lo quita);
// aquí se cambian solo los dos neutros al pintar: el fondo blanco del lienzo → oscuro y la tinta negra por defecto → gris claro.
// El resto (cobalto, pasteles, el que elijas) se pinta exacto. Lo exportado a PNG en oscuro sale como se ve; el archivo no cambia.
const FONDO_OSCURO = '#121212', TINTA = '#1e1e1e', TINTA_OSCURO = '#d3d3d3'; // lo que daba el filtro de Excalidraw con esos dos
const oscuroAhora = () => excali?.getAppState().theme === 'dark';
for (const prop of ['fillStyle', 'strokeStyle']) {
  const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, prop);
  Object.defineProperty(CanvasRenderingContext2D.prototype, prop, { ...d, set(v) { d.set.call(this, typeof v === 'string' && v.toLowerCase() === TINTA && oscuroAhora() ? TINTA_OSCURO : v); } });
}
// Texto dentro de una forma: la tinta negra sigue negra si el relleno es claro (si no, no se leería); clara si no hay relleno o es oscuro.
// TINTA_EXACTA difiere en 1 del negro para que el cambio de arriba no la aclare. Lo usa el pintado de texto (despues.mjs) y el editor.
const TINTA_EXACTA = '#1e1e1f';
const esClaro = (c) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || ''); return !!m && (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) > 140; };
function tintaPara(t) {
  if (!t || t.strokeColor?.toLowerCase() !== TINTA || !t.containerId || !oscuroAhora()) return t?.strokeColor;
  const forma = excali.getSceneElements().find((e) => e.id === t.containerId);
  return esClaro(forma?.backgroundColor) ? TINTA_EXACTA : t.strokeColor;
}
globalThis.nimboTinta = tintaPara;
// Excalidraw guarda en caché cada texto ya pintado y no lo repinta si solo cambia el relleno de su forma: se le sube la versión.
const fondoVisto = new Map();
function repintarTextos(elements) {
  const porId = new Map(elements.map((e) => [e.id, e])), cambian = new Set();
  for (const t of elements) {
    if (t.type !== 'text' || !t.containerId) continue;
    const bg = porId.get(t.containerId)?.backgroundColor;
    if (fondoVisto.has(t.id) && fondoVisto.get(t.id) !== bg) cambian.add(t.id);
    fondoVisto.set(t.id, bg);
  }
  if (cambian.size) excali.updateScene({ elements: excali.getSceneElementsIncludingDeleted().map((e) => (cambian.has(e.id) ? newElementWith(e, {}, true) : e)), captureUpdate: CaptureUpdateAction.NEVER });
}
function tintaEditor() { // el texto que se está escribiendo, con el mismo color con el que se pintará
  const ed = document.querySelector('.excalidraw-wysiwyg'), t = ed && excali?.getAppState().editingTextElement;
  if (!t) return;
  const c = tintaPara(t)?.toLowerCase() === TINTA && oscuroAhora() ? TINTA_OSCURO : tintaPara(t);
  if (c && ed.style.getPropertyValue('color') !== c) ed.style.setProperty('color', c, 'important');
}

// El fondo del lienzo es el único fillRect desde (0,0) (las formas son trazados): así no se oscurecen las formas con relleno blanco.
const rellenar = CanvasRenderingContext2D.prototype.fillRect;
CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
  if (x === 0 && y === 0 && this.fillStyle === '#ffffff' && oscuroAhora()) { this.save(); this.fillStyle = FONDO_OSCURO; rellenar.call(this, x, y, w, h); this.restore(); return; }
  rellenar.call(this, x, y, w, h);
};
function tipoDeFila(fila) { // por sus colores, que no dependen del idioma; la del fondo del lienzo se deja como está
  if (fila.querySelector('[data-testid="color-top-pick-#1e1e1e"]')) return 'trazo';
  if (fila.querySelector('[data-testid="color-top-pick-transparent"]')) return 'fondo';
  return null;
}
function aplicarColor(tipo, color) {
  const sel = excali.getAppState().selectedElementIds, prop = tipo === 'trazo' ? 'strokeColor' : 'backgroundColor';
  // Como Excalidraw: el trazo de una forma colorea también el texto que lleva dentro.
  const tocar = (el) => !el.isDeleted && el[prop] !== color && (sel[el.id] || (tipo === 'trazo' && el.containerId && sel[el.containerId]));
  excali.updateScene({
    elements: excali.getSceneElementsIncludingDeleted().map((el) => (tocar(el) ? newElementWith(el, { [prop]: color }) : el)),
    appState: { [tipo === 'trazo' ? 'currentItemStrokeColor' : 'currentItemBackgroundColor']: color },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY, // EVENTUALLY no sirve: updateScene descarta luego esos cambios del historial
  });
}
const colorActual = (fila) => fila.parentElement.querySelector('.active-color')?.style.getPropertyValue('--swatch-color').toLowerCase() || '';
function completarFila(fila) {
  const tipo = tipoDeFila(fila);
  if (!tipo) return;
  let p = fila.querySelector('.nimbo-cobalto');
  if (!p) {
    p = document.createElement('button'); p.type = 'button'; p.className = 'color-picker__button nimbo-cobalto';
    p.title = 'Cobalto ' + COBALTO; p.setAttribute('aria-label', 'Color cobalto');
    p.style.setProperty('--swatch-color', COBALTO); p.innerHTML = 'C<div class="color-picker__button-outline"></div>';
    p.onclick = () => aplicarColor(tipo, COBALTO);
    const libre = document.createElement('label'), i = document.createElement('input');
    libre.className = 'color-picker__button nimbo-libre'; libre.title = 'Elegir otro color';
    i.type = 'color'; i.setAttribute('aria-label', 'Elegir otro color');
    i.onclick = () => { const c = colorActual(fila); if (/^#[0-9a-f]{6}$/.test(c)) i.value = c; };
    // Arrastrando en el selector llegan muchos «input»: se aplica al parar 150 ms (un paso de deshacer por pausa, no uno por píxel).
    let espera = null;
    i.oninput = () => { clearTimeout(espera); espera = setTimeout(() => aplicarColor(tipo, i.value), 150); };
    i.onchange = () => { clearTimeout(espera); aplicarColor(tipo, i.value); };
    libre.append(i); fila.append(p, libre);
    // Bajo el fondo, los pasteles de las tarjetas del esquema de Nimbo, como recomendados (estilo Miro).
    if (tipo === 'fondo') {
      const pasteles = document.createElement('div'); pasteles.className = 'nimbo-pasteles';
      for (const [nombre, c] of COLORES) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'color-picker__button'; b.title = nombre; b.dataset.color = c.toLowerCase();
        b.setAttribute('aria-label', 'Fondo ' + nombre.toLowerCase()); b.style.setProperty('--swatch-color', c);
        b.innerHTML = '<div class="color-picker__button-outline"></div>'; b.onclick = () => aplicarColor(tipo, c.toLowerCase());
        pasteles.append(b);
      }
      fila.closest('.color-picker-container').after(pasteles);
    }
  }
  const actual = colorActual(fila);
  p.classList.toggle('active', actual === COBALTO);
  fila.closest('.color-picker-container').nextElementSibling?.querySelectorAll('.nimbo-pasteles > button').forEach((b) => b.classList.toggle('active', b.dataset.color === actual));
}

// Tamaño de letra exacto: un campo junto a S/M/L/XL que llama a la misma acción de Excalidraw (changeFontSize admite cualquier valor
// y recoloca el texto y su forma, con su paso de deshacer). Esa acción no está en la API pública: se llega a la App por el árbol de React;
// si un día no se encuentra, el campo no se añade y lo demás sigue igual.
// El grosor del trazo va igual (changeStrokeWidth), con decimales: con mucho zoom el más fino de Excalidraw (1) se ve muy gordo.
function appExcalidraw() {
  const nodo = document.querySelector('.excalidraw'), k = nodo && Object.keys(nodo).find((n) => n.startsWith('__reactFiber$'));
  for (let f = k && nodo[k]; f; f = f.return) if (f.stateNode?.actionManager?.actions?.changeFontSize) return f.stateNode;
  return null;
}
// El valor de lo seleccionado; vacío si son distintos; si no hay nada, el de lo próximo.
function valorActual(elementos, prop, defecto) {
  const v = new Set(elementos.map((e) => e[prop]));
  return elementos.length ? (v.size === 1 ? [...v][0] : '') : defecto;
}
function tamanoActual() { // textos seleccionados o de dentro de las formas
  const st = excali.getAppState(), sel = st.selectedElementIds;
  return valorActual(excali.getSceneElements().filter((e) => e.type === 'text' && (sel[e.id] || (e.containerId && sel[e.containerId]))), 'fontSize', st.currentItemFontSize);
}
function grosorActual() {
  const st = excali.getAppState();
  return valorActual(excali.getSceneElements().filter((e) => st.selectedElementIds[e.id] && e.type !== 'text' && e.type !== 'image'), 'strokeWidth', st.currentItemStrokeWidth);
}
const CAMPOS = [
  { boton: 'fontSize-small', accion: 'changeFontSize', actual: tamanoActual, min: 1, max: 1000, decimales: 0, paso: 1, titulo: 'Tamaño exacto (1–1000)', aria: 'Tamaño exacto de la letra' }, // máximo alto a propósito: con el zoom se usan letras enormes
  { boton: 'strokeWidth-thin', accion: 'changeStrokeWidth', actual: grosorActual, min: 0.01, max: 100, decimales: 2, paso: 0.1, titulo: 'Grosor exacto (0,01–100)', aria: 'Grosor exacto del trazo' },
];
let tecleandoTam = false; // mientras se escribe un número en el campo no se le pisa con el de la selección
function completarCampos() { CAMPOS.forEach(completarCampo); }
function completarCampo(c) {
  const lista = document.querySelector(`[data-testid="${c.boton}"]`)?.closest('.buttonList');
  if (!lista || !excali) return;
  let i = lista.querySelector('.nimbo-tamano');
  if (!i) {
    const app = appExcalidraw();
    if (!app) return;
    i = document.createElement('input'); i.type = 'number'; i.min = '0'; i.max = String(c.max); i.step = String(c.paso);
    // «properties-trigger»: así Excalidraw no da por terminado el texto que se está escribiendo al pinchar aquí ni le devuelve el foco.
    i.className = 'nimbo-tamano properties-trigger';
    i.title = c.titulo; i.setAttribute('aria-label', c.aria);
    i.oninput = () => { tecleandoTam = true; };
    i.onchange = () => { // Intro, salir del campo o las flechas
      tecleandoTam = false;
      const n = Number(Number(i.value).toFixed(c.decimales));
      if (!(n >= c.min)) { i.value = String(c.actual()); return; }
      i.value = String(Math.min(n, c.max));
      app.actionManager.executeAction(app.actionManager.actions[c.accion], 'ui', Number(i.value));
    };
    // Al salir (p. ej. pinchando otro texto) enseña el tamaño de lo que quede seleccionado.
    i.onblur = () => { tecleandoTam = false; i.value = String(c.actual()); };
    i.onkeydown = (e) => {
      const k = e.key.toLowerCase();
      // ⌘Z / ⇧⌘Z / Ctrl+Y deshacen en la pizarra (Excalidraw no atiende atajos dentro de un campo y el ⌘Z del menú solo deshacía el número).
      if ((e.metaKey || e.ctrlKey) && (k === 'z' || k === 'y')) {
        e.preventDefault();
        app.actionManager.executeAction(app.actionManager.actions[k === 'y' || e.shiftKey ? 'redo' : 'undo'], 'keyboard');
        i.value = String(c.actual());
      }
      // Tras Intro, el foco vuelve a la pizarra (si no se está escribiendo un texto, que ya lo recupera solo): así ⌘Z y los atajos van a ella.
      if (e.key === 'Enter') setTimeout(() => { if (!document.querySelector('.excalidraw-wysiwyg')) document.querySelector('.excalidraw-container')?.focus(); });
    };
    lista.append(i);
  }
  if (!(tecleandoTam && document.activeElement === i)) { const v = String(c.actual()); if (i.value !== v) i.value = v; }
}

// Dentro del marco de Nimbo, el primer clic al volver a la pizarra le da el foco a su ventana, y Excalidraw, al recibir el foco, cancela
// el arrastre que acaba de empezar (lo hace por si se soltó el ratón fuera): el recuadro de selección no cogía nada. Se le da el foco antes.
// Y si se estaba escribiendo un tamaño sin Intro, se aplica a lo que estaba seleccionado antes de que el clic cambie la selección.
addEventListener('pointerdown', (e) => {
  if (!document.hasFocus()) window.focus();
  const a = document.activeElement;
  if (a?.classList.contains('nimbo-tamano') && e.target !== a) a.blur();
}, true);

// La rueda del ratón sobre el lienzo hace zoom (Excalidraw solo lo hace con Ctrl/⌘): se reenvía como Ctrl+rueda y usa su propio zoom, centrado en el ratón.
// El trackpad no se toca: dos dedos mueven y pellizcar ya llega como Ctrl+rueda (zoom). Con Shift o ⌘ pulsados, tal cual.
// shortcut: trackpad = hay desplazamiento lateral o wheelDeltaY === -3·deltaY (así lo manda Chromium en Mac); un ratón de rueda libre «suave» puede pasar por trackpad.
const esTrackpad = (e) => e.deltaX !== 0 || e.wheelDeltaY === -3 * e.deltaY;
addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || esTrackpad(e) || !(e.target instanceof HTMLCanvasElement)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const { deltaX, deltaY, deltaMode, clientX, clientY } = e;
  e.target.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, deltaMode, clientX, clientY, ctrlKey: true, bubbles: true, cancelable: true }));
}, { capture: true, passive: false });

// Varias fotos a la vez: Excalidraw solo coge la primera (al soltar, al pegar y con su botón de imagen, que despues.mjs abre con varias).
// Se le da cada una como si se soltara sola y, cuando todas tienen su tamaño final, se ponen en fila centrada y quedan seleccionadas.
const fotosDe = (dt) => [...(dt?.files || [])].filter((f) => f.type.startsWith('image/') || esHeic(f));
async function soltarFotos(fotos, clientX, clientY) {
  const zona = document.querySelector('.excalidraw-container');
  if (!excali || !zona) return;
  const antes = new Set(excali.getSceneElementsIncludingDeleted().map((e) => e.id));
  const cuantas = () => excali.getSceneElementsIncludingDeleted().filter((e) => e.type === 'image' && !antes.has(e.id)).length;
  for (const [i, f] of fotos.entries()) { // de una en una: soltadas de golpe, Excalidraw las mete en otro orden
    const dataTransfer = new DataTransfer(); dataTransfer.items.add(f);
    zona.dispatchEvent(new DragEvent('drop', { dataTransfer, clientX, clientY, bubbles: true, cancelable: true }));
    for (let t = 0; t < 100 && cuantas() <= i; t++) await new Promise((r) => setTimeout(r, 20));
  }
  // Lista = con su archivo y ya sin el cuadrado provisional de 100 px que pone Excalidraw mientras carga (las que fallan, las borra él).
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const nuevas = excali.getSceneElementsIncludingDeleted().filter((e) => e.type === 'image' && !antes.has(e.id));
    const files = excali.getFiles(), provisional = 100 / excali.getAppState().zoom.value;
    const lista = (e) => e.isDeleted || (files[e.fileId] && e.width > 0 && !(e.width === provisional && e.height === provisional));
    if (nuevas.length === fotos.length && nuevas.every(lista)) return enFila(nuevas.filter((e) => !e.isDeleted));
  }
}
function enFila(fotos) {
  if (!fotos.length) return;
  const HUECO = 20, ancho = fotos.reduce((s, e) => s + e.width, 0) + HUECO * (fotos.length - 1), alto = Math.max(...fotos.map((e) => e.height));
  const c = fotos[0]; // todas están centradas donde se soltaron
  let x = c.x + c.width / 2 - ancho / 2; const y = c.y + c.height / 2 - alto / 2;
  const movidas = new Map(fotos.map((e) => { const m = newElementWith(e, { x, y: y + (alto - e.height) / 2 }); x += e.width + HUECO; return [e.id, m]; }));
  excali.updateScene({ elements: excali.getSceneElementsIncludingDeleted().map((e) => movidas.get(e.id) || e), appState: { selectedElementIds: Object.fromEntries(fotos.map((e) => [e.id, true])) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  const st = excali.getAppState();
  if (ancho * st.zoom.value > st.width) excali.scrollToContent([...movidas.values()], { fitToViewport: true, animate: true });
}
let puntero = [innerWidth / 2, innerHeight / 2]; // pegar las deja donde está el ratón, como Excalidraw
addEventListener('pointermove', (e) => { puntero = [e.clientX, e.clientY]; }, true);
addEventListener('drop', (e) => {
  const fotos = fotosDe(e.dataTransfer);
  if (fotos.length < 2) return;
  e.preventDefault(); e.stopImmediatePropagation();
  soltarFotos(fotos, e.clientX, e.clientY);
}, true);
addEventListener('paste', (e) => {
  const fotos = fotosDe(e.clipboardData);
  if (fotos.length < 2 || e.target.closest?.('input, textarea, [contenteditable]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  soltarFotos(fotos, ...puntero);
}, true);
// Botón de imagen con varias elegidas (despues.mjs): se sueltan en el centro y se le dice a Excalidraw que se canceló para que no siga con una.
globalThis.nimboFotos = (r, clientX, clientY) => {
  const fotos = [r].flat();
  if (fotos.length < 2) return fotos[0];
  soltarFotos(fotos, clientX, clientY);
  throw new DOMException('Varias fotos', 'AbortError');
};

// Goma de Nimbo en lugar del borrador de Excalidraw (que quitaba el trazo entero): solo toca lo dibujado con el lápiz y corta la parte
// que cubre el círculo, partiendo el trazo en los trozos que quedan. Tamaño en px de pantalla (no cambia con el zoom), guardado en este
// ordenador. Mientras se arrastra no entra en el historial; al soltar, toda la pasada es un solo paso de deshacer.
const GOMA_MIN = 2, GOMA_MAX = 200;
let gomaPx = Math.min(GOMA_MAX, Math.max(GOMA_MIN, Number(localStorage.getItem('nimbo-goma')) || 20));
let borrando = null; // { antes, ultimo, cambio } durante una pasada
const esGoma = () => excali?.getAppState().activeTool.type === 'eraser';
function enEscena(cx, cy) { const s = excali.getAppState(), z = s.zoom.value; return [(cx - s.offsetLeft) / z - s.scrollX, (cy - s.offsetTop) / z - s.scrollY]; }
function absolutos(el) { // puntos del trazo en la escena, con su giro
  const xs = el.points.map((p) => p[0]), ys = el.points.map((p) => p[1]);
  const cx = el.x + (Math.min(...xs) + Math.max(...xs)) / 2, cy = el.y + (Math.min(...ys) + Math.max(...ys)) / 2, c = Math.cos(el.angle), s = Math.sin(el.angle);
  return el.points.map(([px, py]) => { const x = el.x + px - cx, y = el.y + py - cy; return [cx + x * c - y * s, cy + x * s + y * c]; });
}
function pieza(el, { puntos, presiones }, primera) { // la primera conserva el id del trazo; las demás son trazos nuevos con su mismo estilo
  const [x, y] = puntos[0], rel = puntos.map(([px, py]) => [px - x, py - y]), xs = rel.map((p) => p[0]), ys = rel.map((p) => p[1]);
  const campos = { x, y, angle: 0, points: rel, pressures: presiones, lastCommittedPoint: rel.at(-1), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  if (primera) return newElementWith(el, campos);
  const azar = () => Math.floor(Math.random() * 2 ** 31);
  return { ...el, ...campos, id: crypto.randomUUID(), seed: azar(), version: 1, versionNonce: azar(), index: null, boundElements: null, updated: Date.now() };
}
function borrarTramo(a, b) {
  const r = gomaPx / 2 / excali.getAppState().zoom.value, lista = [];
  let cambio = false;
  for (const el of excali.getSceneElementsIncludingDeleted()) {
    const trozos = !el.isDeleted && !el.locked && el.type === 'freedraw' && el.points.length ? cortarTrazo(absolutos(el), el.pressures, a, b, r + el.strokeWidth / 2) : null;
    if (!trozos) { lista.push(el); continue; }
    cambio = true;
    if (!trozos.length) lista.push(newElementWith(el, { isDeleted: true }));
    else trozos.forEach((t, i) => lista.push(pieza(el, t, i === 0)));
  }
  if (cambio) { borrando.cambio = true; excali.updateScene({ elements: lista, captureUpdate: CaptureUpdateAction.NEVER }); }
}
const cursorGoma = document.createElement('div'); cursorGoma.className = 'nimbo-goma-cursor';
function moverCursorGoma(e) {
  const ver = esGoma() && (borrando || e?.target instanceof HTMLCanvasElement);
  cursorGoma.hidden = !ver;
  if (ver && e) Object.assign(cursorGoma.style, { width: gomaPx + 'px', height: gomaPx + 'px', left: e.clientX - gomaPx / 2 + 'px', top: e.clientY - gomaPx / 2 + 'px' });
}
addEventListener('pointerdown', (e) => {
  if (!esGoma() || e.button !== 0 || !(e.target instanceof HTMLCanvasElement)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  e.target.setPointerCapture?.(e.pointerId);
  document.querySelector('.excalidraw-container')?.focus(); // sin el clic normal, el foco se quedaba en el tamaño y ⌘Z deshacía el número
  const p = enEscena(e.clientX, e.clientY);
  borrando = { antes: excali.getSceneElementsIncludingDeleted(), ultimo: p, cambio: false };
  borrarTramo(p, p);
}, true);
addEventListener('pointermove', (e) => {
  moverCursorGoma(e);
  if (!borrando) return;
  e.stopImmediatePropagation();
  const p = enEscena(e.clientX, e.clientY);
  borrarTramo(borrando.ultimo, p); borrando.ultimo = p;
}, true);
for (const tipo of ['pointerup', 'pointercancel']) addEventListener(tipo, (e) => {
  if (!borrando) return;
  e.stopImmediatePropagation();
  const { antes, cambio } = borrando; borrando = null;
  if (!cambio) return;
  const despues = excali.getSceneElementsIncludingDeleted(); // de antes a después, un solo paso de deshacer
  excali.updateScene({ elements: antes, captureUpdate: CaptureUpdateAction.NEVER });
  excali.updateScene({ elements: despues, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}, true);
// Tamaño de la goma: un panel con barra y número donde Excalidraw pone el de propiedades, solo con la goma elegida.
const panelGoma = document.createElement('div'); panelGoma.className = 'nimbo-goma-panel';
panelGoma.innerHTML = '<label for="nimbo-goma-barra">Tamaño de la goma</label><div><input id="nimbo-goma-barra" type="range" min="' + GOMA_MIN + '" max="' + GOMA_MAX + '"><input type="number" min="' + GOMA_MIN + '" max="' + GOMA_MAX + '" aria-label="Tamaño de la goma en píxeles" class="nimbo-tamano"></div>';
const camposGoma = panelGoma.querySelectorAll('input');
camposGoma.forEach((c) => { c.value = gomaPx; c.oninput = c.onchange = () => {
  const n = Math.round(Number(c.value));
  if (!(n >= GOMA_MIN)) return;
  gomaPx = Math.min(n, GOMA_MAX); localStorage.setItem('nimbo-goma', gomaPx);
  camposGoma.forEach((o) => { if (o !== c) o.value = gomaPx; });
}; });
function completarGoma() {
  const caja = document.querySelector('.excalidraw');
  if (!caja || !excali) return;
  if (panelGoma.parentNode !== caja) caja.append(panelGoma, cursorGoma);
  const g = esGoma();
  panelGoma.hidden = !g; document.documentElement.classList.toggle('nimbo-goma', g);
  if (!g) cursorGoma.hidden = true;
}

// Abrir y «Guardar en…» sobran: Nimbo guarda solo cada pizarra en su archivo (abrir otra la pisaría). Se quitan también sus atajos.
const UI = { canvasActions: { loadScene: false, export: false, saveToActiveFile: false } };
function App({ inicial }) {
  // El tema lo lleva Excalidraw (sin prop «theme»: controlarlo a la vez desde fuera hacía un bucle de renders).
  const api = useRef(null), temaRef = useRef(inicial.appState.theme), primera = useRef(true);
  useEffect(() => {
    avisarTema(temaRef.current);
    // Nimbo tiene su propio botón de claro/oscuro encima de la pizarra: pide el cambio por mensaje.
    const oir = (e) => { if (e.origin === location.origin && e.source === parent && e.data?.nimbo === 'poner-tema' && ['dark', 'light'].includes(e.data.tema)) api.current?.updateScene({ appState: { theme: e.data.tema } }); };
    addEventListener('message', oir); return () => removeEventListener('message', oir);
  }, []);
  useEffect(() => { // el panel de propiedades se monta y desmonta con la selección: se completa cada vez que aparece o cambia
    const ob = new MutationObserver(() => { document.querySelectorAll('.color-picker__top-picks').forEach(completarFila); completarCampos(); tintaEditor(); });
    ob.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => ob.disconnect();
  }, []);
  const alCambiar = (elements, appState, files) => {
    if (appState.theme !== temaRef.current) { temaRef.current = appState.theme; avisarTema(appState.theme); }
    repintarTextos(elements); completarCampos(); completarGoma();
    if (primera.current) { primera.current = false; ultimo = serializeAsJSON(elements, appState, files, 'local'); return; }
    pendiente = { elements, appState, files };
    clearTimeout(temporizador); temporizador = setTimeout(guardar, 600);
  };
  return (
    <Excalidraw initialData={inicial} langCode="es-ES" UIOptions={UI} excalidrawAPI={(a) => { api.current = excali = a; }} onChange={alCambiar}
      onLibraryChange={(items) => { try { localStorage.setItem('nimbo-biblioteca', JSON.stringify(items)); } catch {} }}>
      <MainMenu>
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.DefaultItems.Help />
        <MainMenu.Separator />
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.DefaultItems.ToggleTheme />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
      <WelcomeScreen>
        <WelcomeScreen.Hints.MenuHint />
        <WelcomeScreen.Hints.ToolbarHint />
        <WelcomeScreen.Center><WelcomeScreen.Center.Heading>Pizarra</WelcomeScreen.Center.Heading></WelcomeScreen.Center>
      </WelcomeScreen>
    </Excalidraw>
  );
}

cargar().then((inicial) => createRoot(document.getElementById('app')).render(<App inicial={inicial} />), (e) => {
  console.warn('pizarra: no se pudo abrir', e);
  document.getElementById('app').innerHTML = '<p style="font:15px system-ui;padding:2rem;color:#B42318">No se ha podido abrir esta pizarra (¿el archivo está dañado?). No se ha cambiado nada.</p>';
});
