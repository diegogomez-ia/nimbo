import { esHeic, sinHeic } from './heic.js';
import { insertarEsquema, montarEsquemas, htmlParaGuardar, cargarEsquema } from './esquema.js';
import { hexDe } from './esquema-modelo.js';
const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const base = (p) => p.split('/').at(-1);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('apuntes.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('apuntes.' + k, JSON.stringify(v)); },
};
const svg = (d, z = 18) => `<svg viewBox="0 0 24 24" width="${z}" height="${z}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

let tree = { notas: [], pizarras: [], pdfs: [], carpetas: [] }, current = null, kind = 'nota', marco = null, dirty = false, timer = 0, creating = null, renaming = null;
let expanded = new Set(store.get('abiertos', []));
const cuerpo = $('#cuerpo'), titulo = $('#titulo'), estado = $('#estado');

async function api(method, url, body, raw) {
  let r;
  try {
    r = await fetch(url, {
      method, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      headers: body === undefined ? {} : { 'Content-Type': raw ? 'text/html; charset=utf-8' : 'application/json' },
    });
  } catch { throw new Error('no se pudo conectar con el servidor'); }
  const t = await r.text();
  if (!r.ok) { let m = 'error ' + r.status; try { m = JSON.parse(t).error || m; } catch {} throw Object.assign(new Error(m), { status: r.status }); }
  return t;
}

function aviso(msg) {
  const a = $('#aviso'); a.textContent = msg || ''; a.hidden = !msg;
  clearTimeout(aviso.t); if (msg) aviso.t = setTimeout(() => aviso(''), 6000);
}
function status(txt, err) { estado.textContent = txt; estado.classList.toggle('error', !!err); }
const info = JSON.parse(await api('GET', '/api/info').catch(() => '{}')); // nombre de la bóveda (carpeta de apuntes)
const CLAVE_ULTIMA = 'ultima2:' + (info.nombre || ''); // por bóveda: el puerto es fijo y localStorage se comparte entre todas

/* ---------- Árbol ---------- */
async function loadTree() {
  try { tree = JSON.parse(await api('GET', '/api/tree')); } catch (e) { aviso('No se pudo leer las notas: ' + e.message); return; }
  renderTree(); updateMain();
}
addEventListener('focus', () => { if (!creating && !renaming) loadTree(); });

function updateMain() {
  const vacio = !tree.notas.length && !tree.pizarras?.length && !tree.pdfs?.length && !tree.carpetas.length;
  $('#sin-nada').hidden = !vacio;
  $('#sin-nota').hidden = vacio || !!current;
  $('#editor').hidden = !current;
  $('#editor').classList.toggle('con-pizarra', kind !== 'nota');
  $('#barra').hidden = $('#col-cuerpo').hidden = kind !== 'nota'; // en una pizarra o un PDF solo queda el título
}

const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
function miniBtn(cls, label, icon, fn) {
  const b = el('button', 'mini ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
  b.innerHTML = svg(icon); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b;
}

function inlineInput(value, label, onOk, onCancel) {
  const i = el('input', 'inline'); i.type = 'text'; i.value = value; i.placeholder = label; i.setAttribute('aria-label', label);
  i.spellcheck = false; let done = false;
  const end = (fn, v) => { if (!done) { done = true; fn(v); } };
  i.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); end(onOk, i.value); }
    else if (e.key === 'Escape') { e.preventDefault(); end(onCancel); }
  });
  i.addEventListener('blur', () => end(onCancel));
  setTimeout(() => { i.focus(); i.select(); });
  return i;
}

function newInput(tipo, parent, depth) {
  const li = el('li', 'nuevo'); li.style.setProperty('--d', depth);
  const st = creating;
  const cancel = () => { if (creating === st) { creating = null; renderTree(); } };
  li.append(inlineInput('', { carpeta: 'Nombre de la carpeta', nota: 'Nombre de la nota', pizarra: 'Nombre de la pizarra' }[tipo], (v) => {
    creating = null; doCreate(tipo, parent, v);
  }, cancel));
  return li;
}

function node(kind, path, name, kids, depth) {
  const isNota = kind !== 'carpeta'; // hoja del árbol: nota, pizarra o PDF
  const li = el('li'), row = el('div', 'row ' + kind + (path === current && kind === kindActual() ? ' activa' : ''));
  row.style.setProperty('--d', depth);
  const open = expanded.has(path);
  if (!isNota) {
    const c = miniBtn('chev', (open ? 'Plegar ' : 'Desplegar ') + name, 'M9 6l6 6-6 6', () => toggle(path));
    c.setAttribute('aria-expanded', open); row.append(c);
  }
  const ico = el('span', 'ico'); ico.innerHTML = svg({ carpeta: ICON_CARPETA, nota: ICON_NOTA, pizarra: ICON_PIZARRA, pdf: ICON_PDF }[kind], 16); row.append(ico);
  if (renaming && renaming.path === path && renaming.kind === kind) {
    const st = renaming;
    row.append(inlineInput(name, 'Nuevo nombre', (v) => { renaming = null; renderTree(); doRename(path, v, kind); },
      () => { if (renaming === st) { renaming = null; renderTree(); } }));
  } else {
    const n = el('button', 'nombre'); n.type = 'button'; n.textContent = name;
    if (path === current && kind === kindActual()) n.setAttribute('aria-current', 'true');
    n.addEventListener('click', () => (isNota ? abrirElemento(path, kind) : toggle(path)));
    n.addEventListener('dblclick', () => startRename(path, kind));
    n.addEventListener('keydown', (e) => { if (e.key === 'F2') startRename(path, kind); });
    row.append(n);
  }
  if (!isNota) row.append(botonAnadir(path, name));
  row.addEventListener('contextmenu', (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, menuNodo(path, kind)); });
  li.append(row);
  if (!isNota && open) {
    const ul = el('ul'); kids.forEach((k) => ul.append(k));
    if (creating && creating.parent === path) ul.append(newInput(creating.tipo, path, depth + 1));
    li.append(ul);
  }
  return li;
}

const ICON_PIZARRA = 'M3 4h18M5 4v10h14V4M12 14v3M8 20l4-3 4 3';
const ICON_NOTA = 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5', ICON_CARPETA = 'M3 6h6l2 2h10v11H3z', ICON_CHECK = 'M5 12.5l4.5 4.5L19 7';
const ICON_PDF = 'M12 7C10 5.5 7 5 4 5.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5zM12 7v13';
// «+» que abre el menú «Nuevo» (nota, pizarra, carpeta) dentro de `parent` ('' = raíz)
function botonAnadir(parent, name) {
  const b = miniBtn('add abre-menu', name ? 'Añadir a ' + name : 'Nuevo', 'M12 5v14M5 12h14', () => {
    const r = b.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [['Nota', () => startCreate('nota', parent), { icono: ICON_NOTA }], ['Pizarra', () => startCreate('pizarra', parent), { icono: ICON_PIZARRA }], ['Carpeta', () => startCreate('carpeta', parent), { icono: ICON_CARPETA }]], { disparador: b });
  });
  b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); return b;
}

function renderTree() {
  const rama = (n, pref, d) => [
    ...n.carpetas.map((c) => node('carpeta', pref + c.name, c.name, rama(c, pref + c.name + '/', d + 1), d)),
    ...n.notas.map((x) => node('nota', pref + x, x, null, d)),
    ...(n.pizarras || []).map((x) => node('pizarra', pref + x, x, null, d)),
    ...(n.pdfs || []).map((x) => node('pdf', pref + x, x, null, d)),
  ];
  const ul = el('ul');
  rama(tree, '', 0).forEach((k) => ul.append(k));
  if (creating && !creating.parent) ul.append(newInput(creating.tipo, '', 0));
  $('#arbol').replaceChildren(ul);
}

function toggle(path) { expanded.has(path) ? expanded.delete(path) : expanded.add(path); store.set('abiertos', [...expanded]); renderTree(); }
function startCreate(tipo, parent) {
  if (parent) { expanded.add(parent); store.set('abiertos', [...expanded]); }
  creating = { tipo, parent }; renaming = null; renderTree();
}
function startRename(path, kind) { renaming = { path, kind }; creating = null; renderTree(); }

async function doCreate(tipo, parent, name) {
  name = name.trim();
  if (!name) { renderTree(); return; }
  const p = parent ? parent + '/' + name : name;
  try { await api('POST', '/api/create', { tipo, path: p }); } catch (e) { aviso(e.message); renderTree(); return; }
  await loadTree();
  if (tipo === 'nota') { await abrirElemento(p, 'nota'); cuerpo.focus(); }
  else if (tipo === 'pizarra') await abrirElemento(p, 'pizarra');
}

function remap(from, to) {
  const re = (p) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  if (current) current = re(current);
  expanded = new Set([...expanded].map(re)); store.set('abiertos', [...expanded]);
  const last = store.get(CLAVE_ULTIMA, null); if (last) store.set(CLAVE_ULTIMA, { ...last, path: re(last.path) });
}

async function doRename(from, name, tipo = 'nota') {
  name = name.trim();
  if (tipo === 'pdf' && name && !/\.pdf$/i.test(name)) name += '.pdf';
  if (!name || name === base(from)) return false;
  if (!await guardado()) return false;
  const to = [...from.split('/').slice(0, -1), name].join('/');
  try { await api('POST', '/api/rename', { from, to, tipo }); } catch (e) { aviso(e.message); return false; }
  const antes = current; remap(from, to); await loadTree();
  if (kind === 'pizarra' && current !== antes) montarMarco(current, kind); // la ruta cambió: el marco guarda con la nueva
  if (current) titulo.value = base(current);
  return true;
}

/* ---------- Menú contextual y confirmación ---------- */
const menu = $('#menu');
let disparador = null; // botón que abrió el menú: recupera el foco al cerrar con Esc
function hideMenu(foco) {
  menu.hidden = true;
  disparador?.setAttribute('aria-expanded', 'false'); if (foco) disparador?.focus(); disparador = null;
}
const menuNodo = (path, kind) => [['Renombrar', () => startRename(path, kind)], ['Mover a la papelera', () => trash(path, kind)]];
// items: [texto, fn, { atajo, off, icono, marcada }] o null (separador). `disparador`: botón que lo abre; `arriba`: y es el borde inferior y se abre hacia arriba.
function showMenu(x, y, items, { disparador: d = null, arriba = false } = {}) {
  hideMenu(); disparador = d; d?.setAttribute('aria-expanded', 'true');
  menu.replaceChildren();
  for (const it of items) {
    if (!it) { menu.append(el('hr', 'sep')); continue; } // null = separador
    const [txt, fn, { atajo, off, icono, marcada } = {}] = it;
    const b = el('button', 'opcion'); b.type = 'button'; b.setAttribute('role', marcada === undefined ? 'menuitem' : 'menuitemradio'); b.disabled = !!off;
    if (marcada !== undefined) b.setAttribute('aria-checked', String(marcada));
    if (icono) { const i = el('span', 'ico'); i.innerHTML = svg(icono, 16); b.append(i); }
    const t = el('span', 'txt'); t.textContent = txt; b.append(t);
    if (atajo) { const k = el('span', 'atajo'); k.textContent = atajo; b.append(k); }
    if (marcada) { const k = el('span', 'marca'); k.innerHTML = svg(ICON_CHECK, 14); b.append(k); }
    noBlur(b); b.addEventListener('click', () => { hideMenu(); fn(); }); menu.append(b);
  }
  menu.hidden = false;
  menu.style.left = Math.min(x, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(arriba ? y - menu.offsetHeight : y, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.querySelector('button:not(:disabled)')?.focus();
}
// Flechas, Inicio/Fin y Tab dentro del menú; Esc lo cierra y devuelve el foco
menu.addEventListener('keydown', (e) => {
  const bs = [...menu.querySelectorAll('button:not(:disabled)')], i = bs.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') bs[(i + 1) % bs.length]?.focus();
  else if (e.key === 'ArrowUp') bs[(i - 1 + bs.length) % bs.length]?.focus();
  else if (e.key === 'Home') bs[0]?.focus();
  else if (e.key === 'End') bs.at(-1)?.focus();
  else if (e.key === 'Escape') { hideMenu(true); closePanels(); }
  else if (e.key === 'Tab') hideMenu(true);
  else return;
  e.preventDefault(); e.stopPropagation();
});
document.addEventListener('click', (e) => { if (!menu.contains(e.target) && !e.target.closest('.abre-menu')) hideMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { hideMenu(true); closePanels(); } });

function confirmar(msg, det, si = 'Mover a la papelera') {
  const d = $('#confirmar'); $('#confirmar-msg').textContent = msg; $('#confirmar-det').textContent = det; d.querySelector('.peligro').textContent = si;
  return new Promise((res) => { d.addEventListener('close', () => res(d.returnValue === 'si'), { once: true }); d.returnValue = 'no'; d.showModal(); });
}

async function trash(path, kind) {
  const carpeta = kind === 'carpeta';
  if (!await confirmar(`¿Mover «${base(path)}» a la papelera?`,
    carpeta ? 'Se moverá con todo lo que contiene. Seguirá en la carpeta .papelera de tus apuntes.' : 'Seguirá en la carpeta .papelera de tus apuntes.')) return;
  if (!await guardado()) return;
  try { await api('POST', '/api/delete', { path, tipo: kind }); } catch (e) { aviso(e.message); return; }
  if (current && (current === path || current.startsWith(path + '/'))) { current = null; quitarPizarra(); store.set(CLAVE_ULTIMA, null); }
  await loadTree();
}

/* ---------- Notas y autoguardado ---------- */
const kindActual = () => (current ? kind : null);
const abrirElemento = (path, tipo) => (tipo === 'nota' ? openNote(path) : abrirMarco(path, tipo));
// En una pizarra el título se puede plegar (queda una franja fina con la flecha para recuperarlo); se recuerda entre arranques.
const plegar = el('button', 'mini plegar-titulo'); plegar.type = 'button';
function pintarPlegar() {
  const oculto = store.get('titulo-oculto') === true, txt = oculto ? 'Mostrar título' : 'Ocultar título';
  $('#editor').classList.toggle('titulo-oculto', oculto); plegar.setAttribute('aria-expanded', String(!oculto));
  plegar.title = txt; plegar.setAttribute('aria-label', txt); plegar.innerHTML = svg(oculto ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6', 16);
}
plegar.onclick = () => { store.set('titulo-oculto', store.get('titulo-oculto') !== true); pintarPlegar(); };
titulo.parentElement.append(plegar); pintarPlegar();
// Tema global: la elección (store «tema») manda sobre el sistema; data-tema en <html> lo pone antes tema-inicial.js (sin destello).
const SOL = 'M12 3v2M12 19v2M5 5l1.4 1.4M17.6 17.6L19 19M3 12h2M19 12h2M5 19l1.4-1.4M17.6 6.4L19 5M12 8a4 4 0 100 8 4 4 0 000-8z', LUNA = 'M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z';
const sistemaOscuro = matchMedia('(prefers-color-scheme: dark)'), temaElegido = () => { const t = store.get('tema', null); return t === 'oscuro' || t === 'claro' ? t : null; };
let tema = temaElegido() ?? (sistemaOscuro.matches ? 'oscuro' : 'claro');
const botonTema = el('button', 'tema-pizarra'), botonGlobal = el('button', 'tema-btn'); // el de la franja de la pizarra y el del pie de la barra lateral
for (const b of [botonTema, botonGlobal]) { b.type = 'button'; b.setAttribute('aria-label', 'Modo oscuro'); b.onclick = () => ponerTema(tema === 'oscuro' ? 'claro' : 'oscuro'); }
function pintarBotones() {
  const o = tema === 'oscuro', ico = svg(o ? SOL : LUNA, 16);
  botonTema.innerHTML = ico + `<span>${o ? 'Modo claro' : 'Modo oscuro'}</span>`; botonGlobal.innerHTML = ico + `<span>${o ? 'Modo claro' : 'Modo oscuro'}</span>`;
  for (const b of [botonTema, botonGlobal]) { b.setAttribute('aria-pressed', String(o)); b.title = o ? 'Modo oscuro activado: pulsa para poner toda la app en claro' : 'Pulsa para poner toda la app en oscuro'; }
}
// elegido=false: sigue al sistema y no se guarda. El mismo tema que ya hay no hace nada (evita el bucle con la pizarra).
function ponerTema(t, elegido = true) {
  if (t !== 'oscuro' && t !== 'claro') return;
  if (elegido) { store.set('tema', t); window.nimbo?.tema?.(t); }
  if (t === tema && document.documentElement.dataset.tema === t) return;
  tema = t; document.documentElement.dataset.tema = t; pintarBotones();
  marco?.contentWindow.postMessage({ nimbo: 'poner-tema', tema: t === 'oscuro' ? 'dark' : 'light' }, location.origin);
}
document.documentElement.dataset.tema = tema; pintarBotones(); if (temaElegido()) window.nimbo?.tema?.(tema);
sistemaOscuro.addEventListener('change', () => { if (!temaElegido()) ponerTema(sistemaOscuro.matches ? 'oscuro' : 'claro', false); });
titulo.parentElement.insertBefore(botonTema, plegar);
function quitarPizarra() { marco?.remove(); marco = null; kind = 'nota'; }
// Si el usuario cambia el tema desde el menú de Excalidraw, cambia toda la app.
addEventListener('message', (e) => { if (e.origin === location.origin && marco && e.source === marco.contentWindow && e.data?.nimbo === 'tema' && (e.data.tema === 'dark') !== (tema === 'oscuro')) ponerTema(e.data.tema === 'dark' ? 'oscuro' : 'claro'); });
function montarMarco(path, tipo) { // pizarra o PDF: ocupan el hueco del texto
  marco?.remove();
  marco = el('iframe'); marco.id = 'marco-pizarra'; marco.title = tipo === 'pdf' ? 'PDF' : 'Pizarra'; marco.src = (tipo === 'pdf' ? '/api/pdf?path=' : '/pizarra.html?path=') + enc(path);
  $('#editor').append(marco);
}
async function abrirMarco(path, tipo) {
  if (path === current && kind === tipo) return;
  if (!await guardado()) return;
  quitarPizarra(); kind = tipo; current = path; dirty = false; clearTimeout(timer); cuerpo.replaceChildren();
  titulo.value = base(path); montarMarco(path, tipo);
  const parts = path.split('/'); for (let i = 1; i < parts.length; i++) expanded.add(parts.slice(0, i).join('/'));
  store.set('abiertos', [...expanded]); store.set(CLAVE_ULTIMA, { tipo, path });
  status(''); renderTree(); updateMain();
}
async function openNote(path) {
  if (path === current && kind === 'nota') return;
  if (!await guardado()) return;
  quitarPizarra();
  let html;
  try { html = await api('GET', '/api/note?path=' + enc(path)); } catch (e) { aviso('No se pudo abrir la nota: ' + e.message); return; }
  current = path; dirty = false; cuerpo.innerHTML = html; updateMain(); /* antes de montar: con el editor oculto (al arrancar) la pizarra se medía a 0 y encogía la letra */ montarEsquemas(cuerpo); cuerpo.querySelectorAll('img[data-ajuste=izq],img[data-ajuste=der]').forEach(anclarImg); /* arregla notas viejas; no marca la nota: se guarda al primer cambio */ empezarHistoria(); if (!barraBuscar.hidden) refrescarBuscar(true); titulo.value = base(path);
  const parts = path.split('/'); for (let i = 1; i < parts.length; i++) expanded.add(parts.slice(0, i).join('/'));
  store.set('abiertos', [...expanded]); store.set(CLAVE_ULTIMA, { tipo: 'nota', path });
  status(''); renderTree(); updateMain(); $('#main').scrollTop = 0;
}

function changed() {
  dirty = true; clearTimeout(timer); timer = setTimeout(save, 600);
  clearTimeout(hist.t); hist.t = setTimeout(tomarFoto, 400); // lo que se hace seguido (una palabra, varias flechas) es un solo paso
}

/* Deshacer propio (⌘Z, ⇧⌘Z, Ctrl+Y y los botones): una foto del cuerpo tras cada cambio.
   El de Chrome solo ve execCommand y no deshacía lo que se toca en el DOM a mano (pizarras, filas y columnas, fotos, tamaños). */
const hist = { pila: [], i: -1, t: 0 };
const esPizarra = (n) => n.nodeType === 1 && n.matches('div.esquema[data-esquema]');
const igual = (a, b) => (esPizarra(a) && esPizarra(b) ? a.getAttribute('data-esquema') === b.getAttribute('data-esquema') : a.isEqualNode(b));
const ruta = (n) => { const r = []; for (; n && n !== cuerpo; n = n.parentNode) r.unshift([...n.parentNode.childNodes].indexOf(n)); return n ? r : null; };
function tomarFoto() {
  clearTimeout(hist.t); if (!current) return;
  const dom = cuerpo.cloneNode(true); // el clon comparte las cadenas de las fotos: no duplica los MB de las imágenes
  dom.querySelectorAll('div.esquema[data-esquema]').forEach((d) => d.replaceChildren()); // la pizarra vive en su data-esquema; lo pintado sobra
  const r = rango && cuerpo.contains(rango.startContainer) ? rango : null;
  const sel = r && { a: ruta(r.startContainer), ao: r.startOffset, b: ruta(r.endContainer), bo: r.endOffset };
  const top = hist.pila[hist.i];
  if (top && top.dom.childNodes.length === dom.childNodes.length && [...dom.childNodes].every((n, k) => igual(n, top.dom.childNodes[k]))) { top.sel = sel; return; }
  hist.pila.length = hist.i + 1; hist.pila.push({ dom, sel });
  if (hist.pila.length > 100) hist.pila.shift();
  hist.i = hist.pila.length - 1;
}
function empezarHistoria() { hist.pila = []; hist.i = -1; tomarFoto(); }
function historia(dir) {
  if (!current) return;
  tomarFoto(); // lo escrito hace un instante entra antes de deshacerlo
  const f = hist.pila[hist.i + dir]; if (!f) return;
  hist.i += dir;
  // Solo se cambia el tramo de bloques distinto: el resto no se toca (ni se recargan fotos ni pizarras)
  const A = [...cuerpo.childNodes], B = [...f.dom.childNodes];
  let p = 0, q = 0;
  while (p < A.length && p < B.length && igual(A[p], B[p])) p++;
  while (q < A.length - p && q < B.length - p && igual(A[A.length - 1 - q], B[B.length - 1 - q])) q++;
  const viejos = A.slice(p, A.length - q), nuevos = B.slice(p, B.length - q).map((n) => n.cloneNode(true));
  const unaPizarra = viejos.length === 1 && nuevos.length === 1 && esPizarra(viejos[0]) && esPizarra(nuevos[0]);
  if (!(unaPizarra && cargarEsquema(viejos[0], nuevos[0].getAttribute('data-esquema')))) {
    const tras = A[A.length - q] || null; viejos.forEach((n) => n.remove()); nuevos.forEach((n) => cuerpo.insertBefore(n, tras));
    if (nuevos.some((n) => n.nodeType === 1 && (esPizarra(n) || n.querySelector('div.esquema')))) montarEsquemas(cuerpo);
    cuerpo.querySelectorAll('img[data-ajuste=izq],img[data-ajuste=der]').forEach(anclarImg);
  }
  cerrarSlash(); marcarImg(null);
  if (!document.activeElement?.closest?.('.esquema') || !document.activeElement.isConnected) { // en una pizarra que sigue ahí, el foco se queda en ella
    const nodo = (r) => r?.reduce((n, k) => n?.childNodes[k], cuerpo), a = nodo(f.sel?.a), b = nodo(f.sel?.b), s = getSelection();
    cuerpo.focus({ preventScroll: true });
    try { s.setBaseAndExtent(a, f.sel.ao, b, f.sel.bo); } catch { s.selectAllChildren(cuerpo); s.collapseToEnd(); } // sin cursor guardado: al final
    (s.focusNode?.nodeType === 3 ? s.focusNode.parentElement : s.focusNode)?.scrollIntoView?.({ block: 'nearest' });
  }
  dirty = true; clearTimeout(timer); timer = setTimeout(save, 600);
  if (!barraBuscar.hidden) refrescarBuscar(false);
}
// En burbuja: la pizarra mientras se escribe en una tarjeta corta la propagación y ahí sigue el ⌘Z del texto
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || !cuerpo.contains(e.target)) return;
  const k = e.key.toLowerCase(), dir = k === 'z' ? (e.shiftKey ? 1 : -1) : k === 'y' && !e.shiftKey ? 1 : 0;
  if (dir) { e.preventDefault(); historia(dir); }
});
// Edición → Deshacer del menú de la app: Chrome lo manda como beforeinput
cuerpo.addEventListener('beforeinput', (e) => {
  if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return;
  e.preventDefault(); historia(e.inputType === 'historyUndo' ? -1 : 1);
});
// Con una pizarra abierta, guardar es cosa del marco (pizarra.html expone su propio guardarYa)
const guardado = async () => (await flush()) !== false; // la pizarra devuelve undefined si no tenía nada que guardar
async function flush() { if (marco && kind === 'pizarra') return marco.contentWindow?.guardarYa?.(); clearTimeout(timer); return save(); }
async function save() {
  if (!current || !dirty) return true;
  const path = current, html = htmlParaGuardar(cuerpo); dirty = false; status('Guardando…');
  try { await api('PUT', '/api/note?path=' + enc(path), html, true); if (!dirty) status('Guardado'); return true; }
  catch (e) {
    dirty = true; clearTimeout(timer);
    if (e.status === 413) { status('Error al guardar: la nota supera 20 MB; quita alguna imagen', true); return false; } // reintentar no sirve: se reintenta con el siguiente cambio
    status('Error al guardar: ' + e.message, true); timer = setTimeout(save, 3000); return false;
  }
}
function salida() {
  if (current && dirty) fetch('/api/note?path=' + enc(current), { method: 'PUT', body: htmlParaGuardar(cuerpo), keepalive: true, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
addEventListener('pagehide', salida);
window.guardarYa = flush; // la app de escritorio (electron/main.mjs) lo llama antes de cerrar la ventana
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salida(); });

titulo.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); titulo.blur(); }
  if (e.key === 'Escape' && current) { titulo.value = base(current); titulo.blur(); }
});
titulo.addEventListener('blur', async () => { if (current && !await doRename(current, titulo.value, kind) && current) titulo.value = base(current); });

/* ---------- Editor ---------- */
// Letras como las de Word; solo salen las instaladas en este ordenador (se mide el ancho con y sin ellas)
const lienzo = document.createElement('canvas').getContext('2d');
const ancho = (f) => { lienzo.font = '40px ' + f; return lienzo.measureText('mmmmmmmmmlliWQ@#').width; };
const instalada = (f) => ['monospace', 'serif'].some((g) => ancho(`"${f}", ${g}`) !== ancho(g));
const pila = (g, ...fs) => fs.filter(instalada).map((f) => [f, `"${f}", ${g}`]);
const FUENTES = [['Cuaderno', '"Iowan Old Style", Charter, Georgia, serif'], ['Moderna', '-apple-system, system-ui, sans-serif'], ['A mano', 'Noteworthy, "Bradley Hand", cursive'],
  ...pila('sans-serif', 'Arial', 'Helvetica', 'Helvetica Neue', 'Calibri', 'Aptos', 'Segoe UI', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Gill Sans', 'Futura', 'Avenir Next', 'Optima', 'Century Gothic', 'Impact', 'Comic Sans MS'),
  ...pila('serif', 'Times New Roman', 'Georgia', 'Cambria', 'Palatino', 'Book Antiqua', 'Baskerville', 'Garamond', 'Hoefler Text', 'Didot', 'Charter', 'Rockwell', 'American Typewriter'),
  ...pila('monospace', 'Courier New', 'Menlo', 'Consolas')];
const ESTILOS = [['Texto normal', 'p'], ['Título 1', 'h1'], ['Título 2', 'h2'], ['Título 3', 'h3']];
const SIMBOLOS = [
  ['Flechas', '→ ← ↑ ↓ ↔ ↕ ⇒ ⇐ ⇔ ↗ ↘ ↙ ↖ ⟶ ↳ ↪ ⤴ ⤵'.split(' ')],
  ['Ramas', ['├─', '└─', '│', '┬', '─']],
  ['Matemáticas', '≈ ≠ ≤ ≥ ± × ÷ ∞ √ ∑ ∴ ∵ ∈ ∉ ∅ °'.split(' ')],
  ['Marcas', '✓ ✗ ★ ☆ ● ○ ■ □ ◆ ◇ ▸ ⚠ ¿ ¡ ※'.split(' ')],
  ['Griego', 'α β γ δ Δ λ μ π σ Σ Ω θ'.split(' ')],
];
const GRISES = ['#000000', '#434343', '#666666', '#999999', '#B7B7B7', '#CCCCCC', '#D9D9D9', '#EFEFEF', '#F5F5F5', '#FFFFFF'];
const PUROS = ['#FF0000', '#FF9900', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#9900FF', '#FF00FF', '#FF6FA8', '#8B4513'];
// [fracción de mezcla, hacia 255 (blanco) o 0 (negro)]: de más clara a más oscura; el subrayador solo aclara para que la tinta negra se lea.
const VARIANTES = { texto: [[.8, 255], [.55, 255], [.3, 0], [.55, 0]], marca: [[.9, 255], [.78, 255], [.65, 255], [.5, 255]] };
let esq = null; // selección actual del esquema (evento esquema:seleccion)
const COL = {
  texto: { def: '#1C1B19', icono: 'color', ap: (c) => exec('foreColor', c), cero: ['Color por defecto', () => exec('foreColor', '#1C1B19')], nombre: 'Color del texto' },
  // Esquemas: el valor actual sale de esq.valores[val]; v = qué variantes de tono usa el panel
  et: { def: '#1C1B19', icono: 'color', v: 'texto', val: 'tc', ap: (c) => esq?.aplicar({ tc: c }), cero: ['Color por defecto', () => esq?.aplicar({ tc: '#1C1B19' })], nombre: 'Color del texto de la tarjeta' },
  er: { def: '#FFF3B0', icono: 'relleno', v: 'marca', val: 'color', ap: (c) => esq?.aplicar({ color: c }), cero: ['Sin relleno', () => esq?.aplicar({ color: 'transparente' })], nombre: 'Relleno' },
  eb: { def: '#5E5C57', icono: 'borde', v: 'texto', val: 'borde', ap: (c) => esq?.aplicar({ borde: c }), cero: ['Sin borde', () => esq?.aplicar({ borde: 'ninguno' })], nombre: 'Borde' },
  ef: { def: '#1D4ED8', icono: 'trazo', v: 'texto', val: 'color', ap: (c) => esq?.aplicar({ color: c }), cero: ['Gris por defecto', () => esq?.aplicar({ color: '#5E5C57' })], nombre: 'Color de la flecha' },
  marca: { def: '#FFF1A6', icono: 'mark', ap: (c) => exec('hiliteColor', c), cero: ['Sin subrayador', () => exec('hiliteColor', 'transparent')], nombre: 'Subrayador' },
};
const ICON = {
  imagen: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 8.5a1 1 0 110 .01',
  imgLinea: 'M3 12h4M17 12h4M8 8h8v8H8z', imgIzq: 'M4 5h7v7H4zM14 6h6M14 11h6M4 16h16M4 20h16',
  imgDer: 'M13 5h7v7h-7zM4 6h6M4 11h6M4 16h16M4 20h16', imgCentro: 'M4 4h16M8 8h8v8H8zM4 20h16',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  chev: 'M6 9l6 6 6-6', menos: 'M6 12h12', mas: 'M12 6v12M6 12h12',
  s: 'M5 12h14M16 7.5C15.5 5.5 13.5 5 12 5c-2 0-4 1-4 3s2 2.5 4 3M8 16.5C8.5 18.5 10.5 19 12 19c2 0 4-1 4-3',
  color: 'M6 16l6-12 6 12M8 12h8M5 20h14', mark: 'M4 19h6M14 4l6 6-9 9H6v-5z',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  al: 'M4 6h16M4 12h10M4 18h14', ac: 'M4 6h16M7 12h10M5 18h14', ar: 'M4 6h16M10 12h10M6 18h14', aj: 'M4 6h16M4 12h16M4 18h16',
  ul: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', ol: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4M4 14h3l-3 3.5h3',
  tareas: 'M4 5h6v6H4zM6 8l1 1 2-2M14 8h6M4 14h6v6H4zM14 17h6', tabla: 'M4 5h16v14H4zM4 10h16M4 15h16M10 10v9',
  outdent: 'M4 6h16M12 12h8M4 18h16M8 9l-4 3 4 3', indent: 'M4 6h16M12 12h8M4 18h16M4 9l4 3-4 3',
  omega: 'M4 19h5v-2.2A7 7 0 1115 16.8V19h5', esquema: 'M9 4h6v5H9zM3 15h6v5H3zM15 15h6v5h-6zM12 9v3M6 15v-3h12v3',
  rect: 'M6 7h12a2 2 0 012 2v6a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2z', pildora: 'M8 7h8a5 5 0 010 10H8A5 5 0 018 7z', nota: 'M4 5h16v10l-5 4H4z',
  elipse: 'M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z', rombo: 'M12 4l8 8-8 8-8-8z', circulo: 'M12 4a8 8 0 110 16 8 8 0 010-16z', texto: 'M6 6h12M12 6v13M9 19h6', relleno: 'M5 12l6-7 7 7-6 7zM4 21h16', borde: 'M4 4h16v16H4zM8 8h8v8H8z',
  trazo: 'M4 18c4-10 8 2 16-12', fin: 'M3 12h16M14 7l5 5-5 5', ambas: 'M5 12h14M8 7l-5 5 5 5M16 7l5 5-5 5', ninguna: 'M3 12h18', continua: 'M3 12h18', curva: 'M4 18C11 18 13 6 20 6', recta: 'M4 18L20 6', discontinua: 'M3 12h3M10.5 12h3M18 12h3',
  parrafo: 'M11 6h9M11 12h9M11 18h9M6 4v16M4 6l2-2 2 2M4 18l2 2 2-2',
  borrar: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  arriba: 'M6 15l6-6 6 6', cerrar: 'M6 6l12 12M18 6L6 18',
  hr: 'M3 12h18M8 7h8M8 17h8', quote: 'M5 8h4v4c0 2-1 3-3 3.5M14 8h4v4c0 2-1 3-3 3.5', clear: 'M6 5h12M12 5v14M5 20L19 4',
};
const norm = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let rango = null; // última selección dentro de la nota: los campos de la barra le quitan el foco al editor
function foco() {
  if (document.activeElement === cuerpo) return;
  cuerpo.focus();
  if (rango) { const s = getSelection(); s.removeAllRanges(); s.addRange(rango); }
}
// Formatos de letra: propiedad CSS y etiquetas que los dan
const EN_LINEA = { bold: ['font-weight', 'B,STRONG'], italic: ['font-style', 'I,EM'], underline: ['text-decoration-line', 'U'], strikeThrough: ['text-decoration-line', 'S,STRIKE,DEL'] };
// Línea vacía tras Intro: Chrome copia el estilo en un <span> vacío y execCommand ya no sabe quitárselo; se quita a mano
function quitarEnVacio(cmd) {
  const s = getSelection(), n = s.anchorNode, o = s.anchorOffset, f = EN_LINEA[cmd];
  if (!f || !s.isCollapsed || !q(cmd)) return false;
  const bloque = (n.nodeType === 3 ? n.parentElement : n).closest('p,li,td,th,h1,h2,h3,div,blockquote');
  if (!bloque || !cuerpo.contains(bloque) || bloque.textContent.replace(/\u200b/g, '')) return false;
  const ref = n.nodeType === 1 ? n.childNodes[o] : n; let hecho = false;
  for (let e = n.nodeType === 3 ? n.parentElement : n; e && e !== bloque;) {
    const p = e.parentElement;
    if (f[1].split(',').includes(e.tagName)) { e.replaceWith(...e.childNodes); hecho = true; }
    else if (e.style?.getPropertyValue(f[0])) {
      const v = f[0] === 'font-weight' || f[0] === 'font-style' ? '' : e.style.getPropertyValue(f[0]).replace(cmd === 'underline' ? 'underline' : 'line-through', '').trim();
      v ? e.style.setProperty(f[0], v) : e.style.removeProperty(f[0]); hecho = true;
      if (e.tagName === 'SPAN' && !e.style.length) e.replaceWith(...e.childNodes);
    }
    e = p;
  }
  if (!hecho) return false;
  if (ref?.isConnected) { const r = document.createRange(); ref === n ? r.setStart(n, o) : r.setStartBefore(ref); s.removeAllRanges(); s.addRange(r); }
  else s.collapse(bloque, 0);
  return true;
}
// Sube UN elemento un nivel (o lo pasa a párrafo si es de primer nivel) sin tocar el nivel visual de los demás. El outdent de Chrome parte la lista y deja los hermanos de debajo como lista suelta, un nivel más a la derecha
function subirNivel(li, foto = true) {
  if (foto) tomarFoto();
  const s = getSelection(), n = s.anchorNode, o = s.anchorOffset, lista = li.parentElement, cont = lista.parentElement;
  const sig = []; for (let x = li.nextElementSibling; x; x = x.nextElementSibling) sig.push(x);
  const resto = sig.length ? lista.cloneNode(false) : null; // misma clase/tipo (p. ej. tareas)
  resto?.append(...sig);
  let dest = li;
  if (cont.matches('ul,ol')) { lista.after(li); if (resto) li.after(resto); } // así anida Chrome: <ul> suelta dentro de <ul>
  else if (cont.localName === 'li') { if (resto) li.append(resto); cont.after(li); } // los de debajo cuelgan de él: siguen a su nivel
  else {
    dest = document.createElement('p'); const subs = [...li.children].filter((c) => c.matches('ul,ol'));
    dest.append(...[...li.childNodes].filter((x) => !subs.includes(x))); if (!dest.firstChild) dest.append(document.createElement('br'));
    lista.after(dest); let ref = dest; for (const x of [...subs, resto]) if (x) { ref.after(x); ref = x; }
    li.remove();
  }
  if (!lista.children.length) lista.remove();
  try { s.collapse(n === li ? dest : n, n === li ? 0 : o); } catch { /* sin cursor */ }
  if (dest.localName === 'p') bloqueComoTexto(dest); else liComoTexto();
  changed(); estadoBarra(); return dest;
}
// shortcut: execCommand está obsoleto pero funciona en Safari/Chrome; cambiar a Range API si deja de funcionar
function exec(cmd, val, css = true) {
  foco();
  if (quitarEnVacio(cmd)) { changed(); estadoBarra(); return; }
  document.execCommand('styleWithCSS', false, css);
  const lista = /^insert(Un)?orderedList$/i.test(cmd);
  const desde = (n, o) => { const r = document.createRange(); r.setStart(cuerpo, 0); r.setEnd(n, o); return r.toString().length; };
  const s0 = getSelection(), off = lista && s0.isCollapsed && s0.anchorNode && cuerpo.contains(s0.anchorNode) ? desde(s0.anchorNode, s0.anchorOffset) : -1; // Chrome recrea el texto y el cursor saltaba al principio del <li>: se guarda en caracteres desde el inicio de la nota
  // Chrome mete la lista nueva dentro del <p> (HTML no válido que se rompe al guardar); dentro de un <div> es válida. Todo con execCommand: ⌘Z lo deshace
  if (lista && !listaActual()) document.execCommand('formatBlock', false, 'div');
  document.execCommand(cmd, false, val);
  if (lista && !listaActual()) document.execCommand('formatBlock', false, 'p'); // al quitar la lista el texto quedaba suelto, sin párrafo
  const a = getSelection().anchorNode, bl = off >= 0 && a && (a.nodeType === 3 ? a.parentElement : a).closest('li,p,div,h1,h2,h3,blockquote');
  if (bl && cuerpo.contains(bl) && bl !== cuerpo) { // restaurar en el bloque resultante
    let loc = off - desde(bl, 0); const tw = document.createTreeWalker(bl, NodeFilter.SHOW_TEXT);
    for (let t; (t = tw.nextNode());) if (loc <= t.length) { getSelection().collapse(t, Math.max(loc, 0)); break; } else loc -= t.length;
  }
  if (lista || cmd === 'indent' || cmd === 'outdent') liComoTexto(); // lista hecha de texto grande: la viñeta, del mismo tamaño (al cambiar de nivel Chrome rehace el <li> sin su estilo)
  changed(); estadoBarra();
}
function palabra(sel) { // sin selección: la palabra donde está el cursor
  const n = sel.anchorNode, d = n.data; let a = sel.anchorOffset, z = a;
  if (n.nodeType !== 3) return false;
  while (a > 0 && !/\s/.test(d[a - 1])) a--;
  while (z < d.length && !/\s/.test(d[z])) z++;
  if (a === z) return false;
  sel.setBaseAndExtent(n, a, n, z); return true;
}
// Textos del <li> sin contar sublistas
const propios = (li) => { const tw = document.createTreeWalker(li, NodeFilter.SHOW_TEXT), a = []; while (tw.nextNode()) if (tw.currentNode.parentElement.closest('li') === li) a.push(tw.currentNode); return a; };
// Como en Word, la viñeta/número sigue al texto: si el elemento queda entero dentro de lo cambiado, el <li> toma también el estilo
function liEntero(nodos, prop, val) {
  for (const li of new Set(nodos.map((t) => t.parentElement.closest('li')))) {
    if (li && cuerpo.contains(li) && propios(li).every((t) => nodos.includes(t) || !t.data.replace(/\u200b/g, ''))) li.style.setProperty(prop, val);
  }
}
// Aplica una propiedad CSS a cada trozo de texto seleccionado, envolviéndolo en <span style>.
// Sin execCommand('fontSize'): con texto que ya tenía tamaño se liaba y perdía la selección.
function setEstilo(prop, val) {
  foco();
  const sel = getSelection();
  if (!sel.rangeCount || !cuerpo.contains(sel.anchorNode)) return;
  if (sel.isCollapsed && !palabra(sel)) return estiloVacio(sel, prop, val);
  const r = sel.getRangeAt(0);
  const tw = document.createTreeWalker(cuerpo, NodeFilter.SHOW_TEXT,
    { acceptNode: (n) => (n.data.length && r.intersectsNode(n) && !n.parentElement.closest('.esquema') ? 1 : 2) });
  const nodos = []; while (tw.nextNode()) nodos.push(tw.currentNode);
  if (nodos.length && r.endContainer === nodos.at(-1) && r.endOffset === 0) nodos.pop();
  if (nodos.length && r.startContainer === nodos[0] && r.startOffset === nodos[0].data.length) nodos.shift();
  // Celdas vacías seleccionadas: no tienen texto que envolver; el estilo va en la celda y lo hereda lo que se escriba
  const celdas = [...cuerpo.querySelectorAll('td,th')].filter((c) => r.intersectsNode(c) && !c.textContent.replace(/\u200b/g, ''));
  celdas.forEach((c) => c.style.setProperty(prop, val));
  if (!nodos.length) { if (celdas.length) changed(); return; }
  const ultimo = nodos.at(-1);
  if (r.endContainer === ultimo && r.endOffset < ultimo.data.length) ultimo.splitText(r.endOffset);
  if (r.startContainer === nodos[0] && r.startOffset > 0) nodos[0] = nodos[0].splitText(r.startOffset);
  for (const t of nodos) {
    const p = t.parentElement;
    if (p.tagName === 'SPAN' && p.childNodes.length === 1) { p.style.setProperty(prop, val); continue; } // reutiliza el span: no anida
    const s = el('span'); s.style.setProperty(prop, val); t.replaceWith(s); s.append(t);
  }
  liEntero(nodos, prop, val);
  new Set(nodos.map((t) => bloqueTxt(t))).forEach(bloqueComoTexto);
  const nr = document.createRange(); nr.setStart(nodos[0], 0); nr.setEnd(nodos.at(-1), nodos.at(-1).data.length);
  sel.removeAllRanges(); sel.addRange(nr);
  changed();
}

// Cursor sin texto (línea vacía, tras un espacio): un span con un carácter invisible guarda el estilo
// para lo que se escriba y da su alto a la línea vacía. Si ya hay uno ahí, se reutiliza (no anida).
function estiloVacio(sel, prop, val) {
  if (sel.anchorNode.parentElement?.closest('.esquema')) return;
  let s = sel.anchorNode.parentElement;
  if (!(s?.tagName === 'SPAN' && s.textContent === '​')) {
    s = el('span'); s.append('​'); sel.getRangeAt(0).insertNode(s);
    if (s.nextSibling?.nodeName === 'BR' && !s.nextSibling.nextSibling) s.nextSibling.remove(); // el <br> de relleno de la línea vacía: tras un Intro (en celdas, <br>) el cursor caía detrás de él, fuera del span, y se perdía el estilo
  }
  s.style.setProperty(prop, val);
  const li = s.closest('li'); if (li && !propios(li).some((t) => t.data.replace(/\u200b/g, ''))) li.style.setProperty(prop, val);
  bloqueComoTexto(bloqueTxt(s));
  sel.collapse(s.firstChild, 1);
  changed();
}

const noBlur = (b) => b.addEventListener('mousedown', (e) => e.preventDefault()); // conserva la selección del texto
function tbtn(label, html, run, atajo) {
  const b = el('button', 'tb'); b.type = 'button'; b.innerHTML = html;
  b.setAttribute('aria-label', label); b.title = atajo ? `${label} (${atajo})` : label;
  noBlur(b); if (run) b.addEventListener('click', run); return b;
}
// Botones que se marcan (aria-pressed) cuando su formato está activo bajo el cursor, como en Word
const ESTADO = [], q = (c) => document.queryCommandState(c);
const marca = (b, activo) => { ESTADO.push([b, activo]); return b; };
function estadoBarra() { for (const [b, activo] of ESTADO) b.setAttribute('aria-pressed', String(!!activo())); }
function closePanels() { document.querySelectorAll('.dd .flota').forEach((p) => { p.hidden = true; p.previousSibling.setAttribute('aria-expanded', 'false'); }); }
function abrir(panel, anim = true) { // anim=false cuando se abre con el teclado
  closePanels(); panel.render(); panel.classList.toggle('sin-anim', !anim); panel.style.left = ''; panel.hidden = false;
  panel.previousSibling.setAttribute('aria-expanded', 'true');
  const r = panel.getBoundingClientRect(); if (r.right > innerWidth - 8) panel.style.left = (innerWidth - 8 - r.right) + 'px';
  panel.querySelector('.autofoco')?.focus();
}
function dd(trigger, fill, antes = []) {
  const w = el('div', 'dd'), panel = el('div', 'flota'); panel.hidden = true;
  trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-haspopup', 'true');
  trigger.addEventListener('click', () => { const was = !panel.hidden; closePanels(); if (!was) abrir(panel); });
  panel.render = () => { panel.replaceChildren(); fill(panel); };
  w.append(...antes, trigger, panel); w.panel = panel; return w;
}
function option(txt, fn, close, fuente) {
  const o = el('button', 'opcion'); o.type = 'button'; o.textContent = txt; if (fuente) o.style.fontFamily = fuente;
  noBlur(o); o.addEventListener('click', () => { fn(); close(); }); return o;
}
function tsel(label, txt) {
  const b = tbtn(label, `<span class="txt">${txt}</span>${svg(ICON.chev, 14)}`); b.classList.add('sel'); return b;
}
const group = (...items) => { const g = el('div', 'grupo'); g.setAttribute('role', 'group'); g.append(...items); $('#barra-in').append(g); return g; };

/* Desplegables de estilo y letra */
const bEstilo = tsel('Estilo del párrafo', 'Texto normal'), bFuente = tsel('Tipo de letra', 'Cuaderno');
const ddEstilo = dd(bEstilo, (p) => ESTILOS.forEach(([n, t]) => p.append(option(n, () => exec('formatBlock', t), closePanels))));
const ddFuente = dd(bFuente, (p) => FUENTES.forEach(([n, f]) => p.append(option(n, () => setEstilo('font-family', f), closePanels, f))));
ddFuente.panel.classList.add('largo');

/* Tamaño: − / campo / + (lo usan el texto y las tarjetas del esquema) */
// dec: decimales admitidos (la sangría va en cm con coma decimal)
function campoTam({ min, max, def, aria, nombre, ap, paso = (v, d) => d, dec = 0 }) {
  const ver = (v) => String(v).replace('.', ',');
  const inp = el('input'); inp.type = 'text'; inp.inputMode = dec ? 'decimal' : 'numeric'; inp.value = ver(def); inp.setAttribute('aria-label', aria); inp.title = aria;
  const lim = (v) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 10 ** dec) / 10 ** dec)) : def);
  const leer = () => (inp.value.trim() ? +inp.value.replace(',', '.') : NaN); // vacío = mezcla: vale el de por defecto
  const poner = (px) => { inp.value = ver(px); ap(px); };
  const mover = (d) => { const v = lim(leer()); poner(lim(v + paso(v, d))); };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); poner(lim(leer())); } });
  inp.addEventListener('focus', () => inp.select());
  const div = el('div', 'tam'); div.append(tbtn('Reducir ' + nombre, svg(ICON.menos), () => mover(-1)), inp, tbtn('Aumentar ' + nombre, svg(ICON.mas), () => mover(1)));
  return { div, inp, mover };
}
// Paso del tamaño de letra: 1 hasta 24, 2 hasta 48, 4 hasta 96, 8 por encima; en cada frontera el mismo valor sube y baja por la misma escalera
const pasoTam = (v, d) => d * [1, 2, 4, 8][[24, 48, 96].filter((b) => (d > 0 ? v >= b : v > b)).length];
const { div: tam, inp: inTam, mover: moverTam } = campoTam({
  min: 10, max: 72, def: 19, aria: 'Tamaño del texto en px', nombre: 'tamaño', ap: (px) => setEstilo('font-size', px + 'px'),
  paso: (v, d) => d * ((d > 0 ? v >= 24 : v > 24) ? 2 : 1),
});

/* Colores */
const lum = (h) => [1, 3, 5].reduce((a, i, k) => a + parseInt(h.slice(i, i + 2), 16) * [.299, .587, .114][k], 0) / 255;
const mezcla = (h, t, a) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - t) + a * t).toString(16).padStart(2, '0')).join('');
const ultimoColor = (k) => store.get('ultimo-' + k, COL[k].def);
const colorActual = (k) => { const c = COL[k].val && esq?.valores?.[COL[k].val]; return /^#[0-9a-f]{6}$/i.test(c) ? c : ultimoColor(k); };
function usaColor(k, c) {
  store.set('ultimo-' + k, c); document.querySelector(`[data-barra="${k}"]`).style.background = c; COL[k].ap(c);
}
function muestra(c, ult, fn) {
  const s = el('button', 'muestra' + (lum(c) > .85 ? ' clara' : '') + (c.toLowerCase() === ult.toLowerCase() ? ' elegida' : ''));
  s.type = 'button'; s.style.background = c; s.title = c; s.setAttribute('aria-label', 'Color ' + c); noBlur(s);
  s.addEventListener('click', () => fn(c)); return s;
}
function panelColor(p, k) {
  const ult = colorActual(k), usar = (c) => { usaColor(k, c); closePanels(); };
  p.append(option(COL[k].cero[0], COL[k].cero[1], closePanels));
  const g = el('div', 'rejilla');
  [GRISES, PUROS, ...VARIANTES[COL[k].v || k].map(([t, a]) => PUROS.map((c) => mezcla(c, t, a)))].flat().forEach((c) => g.append(muestra(c, ult, usar)));
  p.append(g);
  const l = el('label', 'personal'), ci = el('input'); ci.type = 'color'; ci.value = /^#[0-9a-f]{6}$/i.test(ult) ? ult : '#1d4ed8';
  ci.setAttribute('aria-label', 'Elegir un color personalizado');
  const personal = (c) => { store.set('recientes', [c, ...store.get('recientes', []).filter((x) => x !== c)].slice(0, 10)); usar(c); };
  ci.addEventListener('change', () => personal(ci.value));
  // Código # escrito a mano (el selector del sistema abre en RGB)
  const hx = el('input', 'hex'); hx.type = 'text'; hx.value = ci.value.toUpperCase(); hx.maxLength = 7; hx.spellcheck = false;
  hx.setAttribute('aria-label', 'Código del color (#RRGGBB)'); hx.placeholder = '#RRGGBB';
  ci.addEventListener('input', () => { hx.value = ci.value.toUpperCase(); hx.removeAttribute('aria-invalid'); });
  hx.addEventListener('input', () => hx.removeAttribute('aria-invalid'));
  hx.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); const c = hexDe(hx.value);
    if (c) personal(c); else hx.setAttribute('aria-invalid', 'true');
  });
  l.append('Personalizado', ci, hx); p.append(l);
  const rec = store.get('recientes', []);
  if (rec.length) {
    const t = el('p', 'titulo-grupo'); t.textContent = 'Recientes'; const r = el('div', 'recientes');
    rec.forEach((c) => r.append(muestra(c, ult, usar))); p.append(t, r);
  }
}
function colorBtn(k) {
  const main = tbtn(COL[k].nombre, svg(ICON[COL[k].icono]) + `<i class="barrita" data-barra="${k}"></i>`, () => usaColor(k, ultimoColor(k)));
  main.querySelector('i').style.background = ultimoColor(k);
  const fl = tbtn('Más colores: ' + COL[k].nombre.toLowerCase(), svg(ICON.chev, 14)); fl.classList.add('flecha');
  return dd(fl, (p) => panelColor(p, k), [main]);
}

/* Enlace */
const hrefActual = () => { const n = getSelection().anchorNode; return (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('a')?.getAttribute('href') || ''; };
function aplicarEnlace(v) {
  v = v.trim(); closePanels(); foco();
  if (!v) { exec('unlink'); return; }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v;
  if (!/^(https?:|mailto:)/i.test(v)) { aviso('Solo se admiten enlaces http, https o mailto'); return; }
  const sel = getSelection(), a = sel.anchorNode?.parentElement?.closest('a');
  if (sel.isCollapsed && a) { a.setAttribute('href', v); changed(); }
  else if (sel.isCollapsed) exec('insertHTML', `<a href="${esc(v)}">${esc(v)}</a>`);
  else exec('createLink', v);
}
const ddEnlace = dd(tbtn('Enlace', svg(ICON.link), null, '⌘K'), (p) => {
  const f = el('form', 'enlace'), i = el('input', 'autofoco'), b = el('button'); i.type = 'text'; i.value = hrefActual(); i.placeholder = 'https://…';
  i.setAttribute('aria-label', 'Dirección del enlace'); i.spellcheck = false; b.type = 'submit'; b.textContent = 'Aplicar';
  f.addEventListener('submit', (e) => { e.preventDefault(); aplicarEnlace(i.value); });
  i.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePanels(); foco(); } });
  f.append(i, b); p.append(f);
});

/* Párrafo, como en Word: interlineado, sangrías y espacio antes y después (estilo en línea de cada párrafo seleccionado) */
const BLOQUE = 'p,h1,h2,h3,li,blockquote';
function bloques() {
  foco();
  const tocados = () => {
    const s = getSelection(); if (!s.rangeCount || !cuerpo.contains(s.anchorNode)) return [];
    const r = s.getRangeAt(0);
    return [...cuerpo.querySelectorAll(BLOQUE)].filter((b) => r.intersectsNode(b) && !b.closest('.esquema') && (b.tagName === 'LI' || !b.querySelector(BLOQUE)));
  };
  let bs = tocados();
  if (!bs.length) { document.execCommand('formatBlock', false, 'p'); bs = tocados(); } // texto suelto sin párrafo
  return bs;
}
function parrafo(estilos) {
  const bs = bloques();
  bs.forEach((b) => Object.entries(estilos).forEach(([k, v]) => b.style.setProperty(k, v))); // '' quita la propiedad
  if (bs.length) changed();
}
const SANGRIA = '1.25cm'; // la de Word
const ESPECIAL = [['Ninguna', '', ''], ['Primera línea', SANGRIA, ''], ['Francesa', '-' + SANGRIA, SANGRIA]];
const INTERLINEADO = [['Normal', ''], ['1,0', '1'], ['1,15', '1.15'], ['1,5', '1.5'], ['2,0', '2'], ['2,5', '2.5'], ['3,0', '3']];
const ddParrafo = dd(tbtn('Párrafo: interlineado, sangría y espaciado', svg(ICON.parrafo)), (p) => {
  const n = rango?.startContainer, b = (n?.nodeType === 3 ? n.parentElement : n)?.closest?.(BLOQUE), cs = b && getComputedStyle(b);
  const px = (prop) => (cs ? parseFloat(cs[prop]) || 0 : 0);
  const titulo = (t) => { const h = el('p', 'titulo-grupo'); h.textContent = t; p.append(h); };
  const fila = (cls, ...hijos) => { const f = el('div', cls); f.append(...hijos); p.append(f); };
  const marca = (o, si) => { o.setAttribute('aria-pressed', String(si)); return o; };
  const campo = (txt, aria, prop, unidad, valor, paso, dec) => {
    const c = campoTam({ min: 0, max: unidad === 'cm' ? 10 : 72, def: 0, dec, aria, nombre: aria.toLowerCase(), paso: (v, d) => d * paso, ap: (v) => parrafo({ [prop]: v + unidad }) }); // 0 explícito: quitarla dejaría el margen de la hoja de estilos
    c.inp.value = String(valor).replace('.', ',');
    const l = el('span'); l.textContent = txt; fila('campo', l, c.div);
  };
  titulo('Interlineado');
  fila('chips', ...INTERLINEADO.map(([t, v]) => marca(option(t, () => parrafo({ 'line-height': v }), closePanels), (b?.style.lineHeight || '') === v)));
  titulo('Sangría');
  campo('Izquierda (cm)', 'Sangría izquierda en cm', 'margin-left', 'cm', Math.round(px('marginLeft') / 37.8 * 100) / 100, .5, 2);
  campo('Derecha (cm)', 'Sangría derecha en cm', 'margin-right', 'cm', Math.round(px('marginRight') / 37.8 * 100) / 100, .5, 2);
  fila('chips', ...ESPECIAL.map(([t, ti, pl]) => marca(option(t, () => parrafo({ 'text-indent': ti, 'padding-left': pl }), closePanels), (b?.style.textIndent || '') === ti)));
  titulo('Espacio entre párrafos');
  campo('Antes (pt)', 'Espacio antes del párrafo en puntos', 'margin-top', 'pt', Math.round(px('marginTop') * .75), 6, 0);
  campo('Después (pt)', 'Espacio después del párrafo en puntos', 'margin-bottom', 'pt', Math.round(px('marginBottom') * .75), 6, 0);
});
ddParrafo.panel.classList.add('parrafo');

function quitarFormato() {
  exec('removeFormat'); exec('unlink');
  const s = getSelection(), r = s.rangeCount && s.getRangeAt(0), a = r && r.commonAncestorContainer;
  // el tamaño y la letra que el bloque copia de su texto (bloqueComoTexto, liEntero): si no, lo limpiado los heredaría
  if (r) cuerpo.querySelectorAll(BLOQUES_TXT + ',li').forEach((b) => { if (r.intersectsNode(b) && !b.closest('.esquema')) { b.style.removeProperty('font-size'); b.style.removeProperty('font-family'); if (!b.style.length) b.removeAttribute('style'); } });
  const lista = r && ((a.nodeType === 3 ? a.parentElement : a).closest('li') || r.cloneContents().querySelector('li'));
  if (!lista) exec('formatBlock', 'p'); // en una lista, formatBlock metía la lista dentro de un <p>
}

/* Listas con casillas */
const enLista = () => { const n = getSelection().anchorNode; return (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('ul'); };
function casillas() {
  foco(); let ul = enLista();
  if (ul?.classList.contains('tareas')) { exec('insertUnorderedList'); return; }
  if (!ul) { exec('insertUnorderedList'); ul = enLista(); }
  if (!ul) return;
  ul.className = 'tareas'; ul.querySelectorAll(':scope > li').forEach((li) => { li.dataset.hecho ??= 'false'; });
  changed();
}

/* Símbolos */
const ddSimbolo = dd(tbtn('Símbolo', svg(ICON.omega)), (p) => {
  const rec = store.get('simbolos', []);
  for (const [t, l] of [...(rec.length ? [['Últimos usados', rec]] : []), ...SIMBOLOS]) {
    const h = el('p', 'titulo-grupo'), g = el('div', 'simbolos'); h.textContent = t;
    l.forEach((s) => {
      const b = el('button', 'simbolo'); b.type = 'button'; b.textContent = s; b.setAttribute('aria-label', 'Insertar ' + s); noBlur(b);
      b.addEventListener('click', () => { exec('insertText', s); store.set('simbolos', [s, ...store.get('simbolos', []).filter((x) => x !== s)].slice(0, 8)); p.render(); });
      g.append(b);
    });
    p.append(h, g);
  }
});
const insertaEsquema = () => { foco(); insertarEsquema(cuerpo); changed(); };

/* Tablas: tamaño en la cuadrícula del botón; filas y columnas con Tab y el clic derecho */
const celdaDe = (n) => { const c = (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('td,th'); return c && cuerpo.contains(c) && !c.closest('.esquema') ? c : null; };
function ponerEn(n, todo) { // todo: selecciona el contenido (Tab, como en Word); si no, cursor al principio
  const r = document.createRange(); r.selectNodeContents(n); if (!todo) r.collapse(true);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function insertarTabla(filas, cols) {
  foco(); if (celdaDe(getSelection().anchorNode)) return aviso('No se puede meter una tabla dentro de otra.');
  const fila = '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>';
  document.execCommand('insertHTML', false, `<table data-nueva=""><tbody>${fila.repeat(filas)}</tbody></table><p><br></p>`); // por execCommand: ⌘Z la quita
  const t = cuerpo.querySelector('table[data-nueva]'); if (!t) return;
  t.removeAttribute('data-nueva'); ponerEn(t.rows[0].cells[0]); changed();
}
function moverCelda(c, paso) {
  const t = c.closest('table'), cs = [...t.querySelectorAll('td,th')].filter((x) => x.closest('table') === t);
  let sig = cs[cs.indexOf(c) + paso];
  if (!sig && paso > 0) { tablaOp(c, 'filaAbajo'); sig = c.parentElement.nextElementSibling.cells[0]; } // Tab en la última celda: fila nueva
  if (sig) ponerEn(sig, true);
}
// Como en Word: al pasar el ratón (o con las flechas) se marcan filas × columnas; clic o Intro la inserta
const ddTabla = dd(tbtn('Tabla', svg(ICON.tabla)), (p) => {
  const F = 8, C = 10, t = el('p', 'titulo-grupo'), g = el('div', 'rejilla-tabla');
  const txt = (f, c) => `${f} ${f > 1 ? 'filas' : 'fila'} × ${c} ${c > 1 ? 'columnas' : 'columna'}`;
  const marcar = (f, c) => { t.textContent = f ? txt(f, c) : 'Insertar tabla'; for (const b of g.children) b.classList.toggle('on', b.f <= f && b.c <= c); };
  for (let f = 1; f <= F; f++) for (let c = 1; c <= C; c++) {
    const b = el('button'); b.type = 'button'; b.tabIndex = -1; b.f = f; b.c = c; b.setAttribute('aria-label', 'Tabla de ' + txt(f, c));
    noBlur(b); b.addEventListener('pointerenter', () => marcar(f, c)); b.addEventListener('focus', () => marcar(f, c));
    b.addEventListener('click', () => { closePanels(); insertarTabla(f, c); });
    g.append(b);
  }
  g.firstChild.tabIndex = 0; g.firstChild.classList.add('autofoco'); // una sola parada de Tab; dentro, flechas
  g.addEventListener('pointerleave', () => { if (!g.contains(document.activeElement)) marcar(0, 0); });
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closePanels(); foco(); return; }
    const [df, dc] = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key] || []; if (df === undefined) return;
    e.preventDefault(); const b = document.activeElement, f = b.f + df, c = b.c + dc;
    if (f >= 1 && f <= F && c >= 1 && c <= C) g.children[(f - 1) * C + c - 1].focus();
  });
  marcar(0, 0); p.append(t, g);
});
// shortcut: los cambios de filas y columnas no entran en ⌘Z (DOM directo); pasar a execCommand si molesta
function tablaOp(c, op) {
  const tr = c.parentElement, t = tr.closest('table'), i = c.cellIndex;
  if (op === 'filaArriba' || op === 'filaAbajo') {
    const n = tr.cloneNode(true); for (const x of n.cells) x.innerHTML = '<br>';
    tr[op === 'filaArriba' ? 'before' : 'after'](n); ponerEn(n.cells[Math.min(i, n.cells.length - 1)]);
  } else if (op === 'colIzq' || op === 'colDer') {
    for (const f of t.rows) { const x = f.cells[Math.min(i, f.cells.length - 1)], n = x.cloneNode(false); n.innerHTML = '<br>'; x[op === 'colIzq' ? 'before' : 'after'](n); }
    ponerEn(tr.cells[op === 'colIzq' ? i : i + 1]);
  } else if (op === 'quitarFila' && t.rows.length > 1) {
    const otra = tr.nextElementSibling || tr.previousElementSibling; tr.remove(); ponerEn(otra.cells[Math.min(i, otra.cells.length - 1)]);
  } else if (op === 'quitarCol' && tr.cells.length > 1) {
    for (const f of [...t.rows]) f.cells[i]?.remove(); ponerEn(tr.cells[Math.min(i, tr.cells.length - 1)]);
  } else { // quitar la tabla, o su última fila o columna
    const fuera = t.nextElementSibling || t.previousElementSibling; t.remove(); if (fuera) ponerEn(fuera);
  }
  changed();
}

/* Estilos de viñeta y numeración, como en Word (list-style-type en línea en la lista donde está el cursor) */
const VINETAS = [['Círculo', 'disc', '•'], ['Círculo vacío', 'circle', '◦'], ['Cuadrado', 'square', '▪'], ['Guion', "'– '", '–'], ['Raya', "'— '", '—'], ['Flecha', "'→ '", '→'], ['Marca', "'✓ '", '✓'], ['Rombo', "'◆ '", '◆']];
const NUMEROS = [['Números', 'decimal', '1.'], ['Números con paréntesis', 'parentesis', '1)'], ['Letras minúsculas', 'lower-alpha', 'a.'], ['Letras mayúsculas', 'upper-alpha', 'A.'], ['Números romanos en minúscula', 'lower-roman', 'i.'], ['Números romanos en mayúscula', 'upper-roman', 'I.']];
const listaActual = () => { const n = getSelection().anchorNode; return (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('ul,ol'); };
const sinComillas = (t) => t.replace(/["']/g, '');
function estiloLista(tag, tipos, tipo) {
  foco(); let l = listaActual();
  if (l?.tagName === tag) l.classList.remove('tareas'); // de casillas a viñetas sin quitar la lista
  else { exec(tag === 'OL' ? 'insertOrderedList' : 'insertUnorderedList'); l = listaActual(); }
  if (!l || !cuerpo.contains(l)) return;
  l.style.listStyleType = tipo === tipos[0][1] ? '' : tipo; changed();
}
function listaBtn(tag, nombre, icono, tipos) {
  const cmd = tag === 'OL' ? 'insertOrderedList' : 'insertUnorderedList';
  const main = marca(tbtn(nombre, svg(ICON[icono]), () => exec(cmd)), () => { const l = listaActual(); return l?.tagName === tag && !l.classList.contains('tareas'); });
  const fl = tbtn((tag === 'OL' ? 'Estilos de numeración' : 'Estilos de viñeta'), svg(ICON.chev, 14)); fl.classList.add('flecha');
  return dd(fl, (p) => {
    const l = listaActual(), cur = l?.tagName === tag && !l.classList.contains('tareas') ? sinComillas(l.style.listStyleType || tipos[0][1]) : null;
    const g = el('div', 'estilos-lista');
    tipos.forEach(([n, t, m]) => {
      const o = option(m, () => estiloLista(tag, tipos, t), closePanels); o.title = n; o.setAttribute('aria-label', n); o.setAttribute('aria-pressed', String(cur === sinComillas(t))); g.append(o);
    });
    p.append(g);
  }, [main]);
}

/* Barra */
group(tbtn('Deshacer', svg(ICON.undo), () => historia(-1), '⌘Z'), tbtn('Rehacer', svg(ICON.redo), () => historia(1), '⇧⌘Z'));
group(ddEstilo, ddFuente);
group(tam);
group(
  marca(tbtn('Negrita', '<span class="letra">B</span>', () => exec('bold'), '⌘B'), () => q('bold')),
  marca(tbtn('Cursiva', '<span class="letra i">I</span>', () => exec('italic'), '⌘I'), () => q('italic')),
  marca(tbtn('Subrayado', '<span class="letra u">U</span>', () => exec('underline'), '⌘U'), () => q('underline')),
  marca(tbtn('Tachado', svg(ICON.s), () => exec('strikeThrough'), '⇧⌘X'), () => q('strikeThrough')),
);
group(colorBtn('texto'), colorBtn('marca'), ddEnlace);
group(
  ...[['Alinear a la izquierda', 'al', 'justifyLeft'], ['Centrar', 'ac', 'justifyCenter'], ['Alinear a la derecha', 'ar', 'justifyRight'], ['Justificar', 'aj', 'justifyFull']]
    .map(([n, i, c]) => marca(tbtn(n, svg(ICON[i]), () => exec(c)), () => q(c))), ddParrafo,
);
group(
  listaBtn('UL', 'Lista con viñetas', 'ul', VINETAS), listaBtn('OL', 'Lista numerada', 'ol', NUMEROS),
  marca(tbtn('Lista de casillas', svg(ICON.tareas), casillas), () => !!listaActual()?.classList.contains('tareas')),
  tbtn('Reducir sangría', svg(ICON.outdent), () => exec('outdent')), tbtn('Aumentar sangría', svg(ICON.indent), () => exec('indent')),
);
group(ddSimbolo, tbtn('Imagen', svg(ICON.imagen), elegirImagen), tbtn('Esquema', svg(ICON.esquema), insertaEsquema), ddTabla, tbtn('Línea separadora', svg(ICON.hr), () => exec('insertHorizontalRule')), tbtn('Cita', svg(ICON.quote), () => exec('formatBlock', 'blockquote')));
group(tbtn('Quitar formato', svg(ICON.clear), quitarFormato, '⌘\\'));

/* Barra contextual del esquema: cambia la de arriba, como en Word, según lo seleccionado (esquema.js emite esquema:seleccion) */
const refs = []; // [botón, propiedad, valor]: valor true = interruptor
// cmd: si se está escribiendo en una tarjeta, el botón da formato solo a lo seleccionado (execCommand)
const ctxBtn = (label, html, prop, valor, cmd, atajo) => {
  const b = tbtn(label, html, () => (cmd && esq?.editando ? esq.formatoTexto(cmd) : esq?.aplicar({ [prop]: valor === true ? !esq.valores[prop] : valor })), atajo);
  refs.push([b, prop, valor]); return b;
};
const ctxTxt = (label, fn) => { const b = tbtn(label, `<span class="txt">${label}</span>`, fn); b.classList.add('tx'); return b; };
const ctx = (tipo, ...items) => { const g = group(...items); g.classList.add('ctx'); g.hidden = true; g.dataset.ctx = tipo; return g; };
const etiqCtx = el('span', 'etiq-ctx');
const tamTarjeta = campoTam({ min: 10, max: 200, def: 14, paso: pasoTam, aria: 'Tamaño de letra de la tarjeta en px', nombre: 'tamaño de letra', ap: (px) => (esq?.editando && esq.tamTexto(px)) || esq?.aplicar({ fs: px }) }); // con palabras seleccionadas, solo esas
const grosorBorde = campoTam({ min: 1, max: 4, def: 1, aria: 'Grosor del borde (1 a 4)', nombre: 'grosor del borde', ap: (px) => esq?.aplicar({ ba: px }) });
const grosorFlecha = campoTam({ min: 1, max: 6, def: 2, aria: 'Grosor de la flecha (1 a 6)', nombre: 'grosor de la flecha', ap: (px) => esq?.aplicar({ g: px }) });
const ddCtx = ['et', 'er', 'eb', 'ef'].map(colorBtn);
const FORMAS_ES = [['rect', 'Rectángulo'], ['pildora', 'Píldora'], ['nota', 'Pósit'], ['elipse', 'Elipse'], ['rombo', 'Rombo'], ['circulo', 'Círculo (inicio o fin de BPMN)'], ['texto', 'Texto suelto (sin tarjeta)']];
const ctxGrupos = [
  ctx('etiq', etiqCtx),
  ctx('nodos', tamTarjeta.div),
  ctx('nodos', ctxBtn('Negrita', '<span class="letra">B</span>', 'b', true, 'bold', '⌘B'), ctxBtn('Cursiva', '<span class="letra i">I</span>', 'i', true, 'italic', '⌘I'), ctxBtn('Subrayado', '<span class="letra u">U</span>', 'u', true, 'underline', '⌘U')),
  ctx('nodos', ctxBtn('Alinear a la izquierda', svg(ICON.al), 'al', 'izq'), ctxBtn('Centrar', svg(ICON.ac), 'al', 'centro'), ctxBtn('Alinear a la derecha', svg(ICON.ar), 'al', 'der')),
  ctx('nodos', ddCtx[0], ddCtx[1], ddCtx[2]),
  ctx('nodos', grosorBorde.div),
  ctx('nodos', ...FORMAS_ES.map(([f, n]) => ctxBtn(n, svg(ICON[f]), 'forma', f))),
  ctx('nodos', ctxTxt('Ajustar al texto', () => esq?.ajustarAlTexto())),
  ctx('flechas', ddCtx[3], grosorFlecha.div),
  ctx('flechas', ...[['fin', 'Punta al final'], ['ambas', 'Punta en ambos extremos'], ['ninguna', 'Sin punta']].map(([p, n]) => ctxBtn(n, svg(ICON[p]), 'punta', p))),
  ctx('flechas', ctxBtn('Línea continua', svg(ICON.continua), 'estilo', 'continua'), ctxBtn('Línea discontinua', svg(ICON.discontinua), 'estilo', 'discontinua')),
  ctx('flechas', ctxBtn('Flecha curva', svg(ICON.curva), 'tipo', 'curva'), ctxBtn('Flecha recta', svg(ICON.recta), 'tipo', 'recta')),
  ctx('flechas', ctxTxt('Etiqueta', () => esq?.editar())),
  ctx('etiq', tbtn('Borrar', svg(ICON.borrar), () => esq?.borrar())),
];
document.addEventListener('esquema:tamtexto', (e) => { if (document.activeElement !== tamTarjeta.inp) tamTarjeta.inp.value = e.detail; });
document.addEventListener('esquema:seleccion', (e) => {
  const antes = esq?.tipo; esq = e.detail.tipo ? e.detail : null;
  const t = esq?.tipo || null, v = esq?.valores || {};
  if (t !== (antes || null)) closePanels();
  document.querySelectorAll('#barra-in > .grupo:not(.ctx)').forEach((g) => { g.hidden = !!t; });
  ctxGrupos.forEach((g) => { g.hidden = !t || (g.dataset.ctx !== 'etiq' && g.dataset.ctx !== t); });
  if (!t) return;
  const n = esq.n; etiqCtx.textContent = t === 'nodos' ? (n > 1 ? n + ' tarjetas' : 'Tarjeta') : (n > 1 ? n + ' flechas' : 'Flecha');
  refs.forEach(([b, p, x]) => b.setAttribute('aria-pressed', String(v[p] === x || (x === true && v[p] === true))));
  for (const [c, val] of [[tamTarjeta.inp, v.fs], [grosorBorde.inp, v.ba], [grosorFlecha.inp, v.g]]) if (document.activeElement !== c) c.value = val == null ? '' : Math.round(val); // vacío = mezcla
  ['et', 'er', 'eb', 'ef'].forEach((k) => { const c = v[COL[k].val]; document.querySelector(`[data-barra="${k}"]`).style.background = /^#[0-9a-f]{6}$/i.test(c) ? c : ''; });
});
document.addEventListener('click', (e) => { if (!e.target.closest('.dd')) closePanels(); });
document.execCommand('defaultParagraphSeparator', false, 'p');

/* La barra refleja el estilo, la letra y el tamaño bajo el cursor */
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (!s.rangeCount || !cuerpo.contains(s.anchorNode)) return;
  rango = s.getRangeAt(0).cloneRange();
  if (sl && !consultaSlash()) cerrarSlash();
  let n0 = s.anchorNode; if (n0.nodeType !== 3) n0 = n0.childNodes[s.anchorOffset] || n0;
  if (n0.matches?.('table,thead,tbody,tr')) n0 = n0.querySelector('td,th') || n0; // tabla entera seleccionada: vale su primera celda
  const e0 = n0.nodeType === 3 ? n0.parentElement : n0, cs = getComputedStyle(e0);
  const h = e0.closest('h1,h2,h3'), ff = cs.fontFamily.replace(/["']/g, '');
  bEstilo.querySelector('.txt').textContent = h ? 'Título ' + h.tagName[1] : 'Texto normal';
  bFuente.querySelector('.txt').textContent = FUENTES.find(([, f]) => ff.split(',')[0] === f.split(',')[0].replace(/"/g, ''))?.[0] || 'Cuaderno'; // igual, no «empieza por»: Helvetica ≠ Helvetica Neue
  if (document.activeElement !== inTam) inTam.value = Math.round(parseFloat(cs.fontSize));
  estadoBarra();
});

/* Sustituciones automáticas */
// Las dos últimas reglas completan «<=>» y «<->» (que antes se convirtieron en ≤ y ←). «-->» va antes que «->».
const FLECHAS = [['≤>', '⇔'], ['←>', '↔'], ['-->', '⟶'], ['->', '→'], ['<-', '←'], ['=>', '⇒'], ['!=', '≠'], ['>=', '≥'], ['<=', '≤'], ['|-', '├─'], ['\\-', '└─']];
function flechas() {
  const s = getSelection(), n = s.anchorNode;
  if (!s.isCollapsed || !n || n.nodeType !== 3) return;
  const antes = n.data.slice(0, s.anchorOffset);
  const r = FLECHAS.find(([k]) => antes.endsWith(k));
  if (!r) return;
  s.setBaseAndExtent(n, s.anchorOffset - r[0].length, n, s.anchorOffset);
  document.execCommand('insertText', false, r[1]); // por execCommand para que Cmd+Z lo deshaga
}

// Como en Word: «- » o «1. » al principio de un párrafo normal lo convierte en lista de guiones o numerada
function guionALista() {
  const s = getSelection(), n = s.anchorNode, p = s.isCollapsed && n && (n.nodeType === 3 ? n.parentElement : n).closest('p');
  if (!p || !cuerpo.contains(p) || p.closest('ul,ol,blockquote,.esquema')) return;
  const r = document.createRange(); r.setStart(p, 0); r.setEnd(n, s.anchorOffset);
  const m = /^([-–]|1\.)[ \u00a0]$/.exec(r.toString().replace(/\u200b/g, '')), largo = m?.[0].length; // \u200b: el hueco invisible que guarda el estilo de una línea vacía
  if (!m || r.cloneContents().querySelector('img') || n.nodeType !== 3 || s.anchorOffset < largo) return;
  const c = getComputedStyle(n.parentElement), letra = { 'font-size': c.fontSize, 'font-family': c.fontFamily }; // antes de borrar: si el <span> queda vacío, Chrome lo quita
  r.setStart(n, s.anchorOffset - largo); s.removeAllRanges(); s.addRange(r); document.execCommand('delete'); // por execCommand para que ⌘Z lo deshaga
  if (m[1] === '1.') estiloLista('OL', NUMEROS, 'decimal'); else estiloLista('UL', VINETAS, "'– '");
  liComoTexto(letra);
}
// La viñeta (::marker) usa la letra del <li>: si el texto donde está el cursor tiene otro tamaño o letra, el <li> la copia
function liComoTexto(letra) { // letra: tamaño y fuente ya leídos (si no, los del texto del cursor)
  const n = getSelection().anchorNode; let e = n && (n.nodeType === 3 ? n.parentElement : n); const li = e?.closest?.('li');
  if (!li || !cuerpo.contains(li) || li.closest('.esquema')) return;
  if (e === li) e = document.createTreeWalker(li, NodeFilter.SHOW_TEXT).nextNode()?.parentElement || li.querySelector('span'); // cursor fuera del texto (o aún sin texto, solo <span><br>): vale el del propio elemento
  if (!letra && (!e || e === li)) return;
  const ce = letra ? null : getComputedStyle(e), cl = getComputedStyle(li);
  for (const k of ['font-size', 'font-family']) { const v = letra ? letra[k] : ce.getPropertyValue(k); if (v !== cl.getPropertyValue(k)) li.style.setProperty(k, v); }
}

// Igual para los bloques de texto (p, títulos, cita, celdas): su línea mínima y su margen (em) salen del bloque, no del <span>.
// Si todo su texto (o su span, si está vacío) tiene un mismo tamaño y fuente, el bloque los copia.
const BLOQUES_TXT = 'p,h1,h2,h3,blockquote,td,th,div';
function bloqueComoTexto(b) {
  if (!b || b === cuerpo || !cuerpo.contains(b) || b.closest('.esquema,li') || b.querySelector('p,h1,h2,h3,blockquote,div,ul,ol,table')) return;
  const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), es = [];
  while (tw.nextNode()) if (tw.currentNode.data.replace(/\u200b/g, '')) es.push(tw.currentNode.parentElement);
  if (!es.length) { const sp = b.querySelector('span'); if (sp) es.push(sp); }
  if (!es.length) return;
  const cs = es.map((e) => getComputedStyle(e)), cb = getComputedStyle(b);
  for (const k of ['font-size', 'font-family']) { const v = cs[0].getPropertyValue(k); if (cs.every((c) => c.getPropertyValue(k) === v) && v !== cb.getPropertyValue(k)) b.style.setProperty(k, v); }
}
const bloqueTxt = (n) => n && (n.nodeType === 3 ? n.parentElement : n).closest?.(BLOQUES_TXT);

/* Comando «/» */
const slash = $('#slash'); let sl = null; // {q, items, i, c}
const ORDENES = [
  ['Título 1', () => exec('formatBlock', 'h1')], ['Título 2', () => exec('formatBlock', 'h2')], ['Título 3', () => exec('formatBlock', 'h3')],
  ['Lista', () => exec('insertUnorderedList')], ['Lista numerada', () => exec('insertOrderedList')], ['Casillas', casillas],
  ['Cita', () => exec('formatBlock', 'blockquote')], ['Línea', () => exec('insertHorizontalRule')], ['Esquema', insertaEsquema], ['Tabla', () => abrir(ddTabla.panel, false)], ['Pizarra pequeña', () => { foco(); insertarEsquema(cuerpo, { ajuste: 'izq' }); changed(); }],
  ['Símbolo', () => abrir(ddSimbolo.panel, false)], ['Rama', () => exec('insertText', '├─ ')], ['Flecha', () => exec('insertText', '→ ')],
];
function consultaSlash() {
  const s = getSelection(), n = s.anchorNode;
  if (!s.isCollapsed || !n || n.nodeType !== 3 || !cuerpo.contains(n)) return null;
  const m = /(^|\s)\/([^\s/]*)$/.exec(n.data.slice(0, s.anchorOffset));
  if (!m) return null;
  if (!m[1] && m.index === 0) { // «/» al inicio del nodo: tiene que ser también el inicio de la línea
    const r = document.createRange(); r.setStart(n.parentElement.closest('p,h1,h2,h3,li,blockquote') || cuerpo, 0); r.setEnd(n, 0);
    if (/\S$/.test(r.toString())) return null;
  }
  return { q: m[2], n, off: s.anchorOffset };
}
function cerrarSlash() { sl = null; slash.hidden = true; }
function pintarSlash() {
  slash.replaceChildren();
  sl.items.forEach(([t], k) => {
    const b = el('button', 'opcion'); b.type = 'button'; b.textContent = t; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', k === sl.i);
    noBlur(b); b.addEventListener('click', () => elegirSlash(k)); slash.append(b);
  });
  slash.hidden = false;
  const r = getSelection().getRangeAt(0).getBoundingClientRect(), b = (r.width || r.height) ? r : sl.c.n.parentElement.getBoundingClientRect();
  slash.style.left = Math.min(b.left, innerWidth - slash.offsetWidth - 8) + 'px';
  slash.style.top = Math.min(b.bottom + 4, innerHeight - slash.offsetHeight - 8) + 'px';
}
function actualizarSlash() {
  const c = consultaSlash(), items = c && ORDENES.filter(([t]) => norm(t).includes(norm(c.q)));
  if (!c || !items.length) { cerrarSlash(); return; }
  sl = { i: sl && sl.q === c.q ? sl.i : 0, q: c.q, items, c }; pintarSlash();
}
function elegirSlash(k) {
  const { items, c } = sl; cerrarSlash();
  getSelection().setBaseAndExtent(c.n, c.off - c.q.length - 1, c.n, c.off);
  document.execCommand('delete'); items[k][1](); changed();
}

const enEsquema = (e) => !!e.target.closest?.('.esquema');
cuerpo.addEventListener('input', (e) => {
  if (!enEsquema(e)) {
    if (e.inputType === 'insertText' && e.data && !e.isComposing) flechas();
    if (e.inputType === 'insertText' && e.data === ' ' && !e.isComposing) guionALista();
    if (e.inputType === 'insertParagraph') { const b = bloqueTxt(getSelection().anchorNode); bloqueComoTexto(b); bloqueComoTexto(b?.previousElementSibling); } // Intro: el párrafo nuevo y el de arriba, al tamaño de su texto
    if (e.inputType === 'insertParagraph') liComoTexto(); // Intro en una lista: el elemento nuevo, con la viñeta al tamaño del texto
    if (e.inputType === 'insertParagraph') { const li = enLista()?.classList.contains('tareas') && getSelection().anchorNode.parentElement.closest('li'); if (li) li.dataset.hecho = 'false'; }
    if (sl || e.data === '/') actualizarSlash();
  }
  changed();
});
cuerpo.addEventListener('keydown', (e) => {
  if (enEsquema(e)) return;
  if (sl) {
    const mov = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (mov) { e.preventDefault(); sl.i = (sl.i + mov + sl.items.length) % sl.items.length; pintarSlash(); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); elegirSlash(sl.i); return; }
    if (e.key === 'Escape') { e.preventDefault(); cerrarSlash(); return; }
  }
  if (e.ctrlKey && e.altKey && !e.metaKey && e.getModifierState('AltGraph')) return; // Windows manda AltGr como Ctrl+Alt: con teclado español «|@#[]\{}» no son atajos (en Mac ⌘⌥ sigue igual)
  const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (e.key === 'Tab' && !cmd && !e.altKey) { // como en Word: en tablas cambia de celda; en listas mete o saca un nivel; en el texto, un hueco ancho
    e.preventDefault();
    const celda = celdaDe(getSelection().anchorNode); if (celda) return moverCelda(celda, e.shiftKey ? -1 : 1);
    const sn = getSelection().anchorNode, li = getSelection().isCollapsed && (sn?.nodeType === 3 ? sn.parentElement : sn)?.closest?.('li');
    if (e.shiftKey && li && cuerpo.contains(li)) subirNivel(li);
    else if (listaActual()) exec(e.shiftKey ? 'outdent' : 'indent', undefined, false); // listaActual: también numeradas (enLista solo ve <ul>)
    else if (!e.shiftKey) document.execCommand('insertText', false, '\u2003\u2003'); // dos espacios eme: no se colapsan como \t
    return;
  }
  if (e.key === 'Backspace' && !cmd && !e.altKey) { // como en Word, en dos pasos: 1.º Retroceso en un elemento vacío le quita la viñeta (sin borrarlo ni subirlo); 2.º lo pasa a párrafo normal
    const s = getSelection(), n = s.anchorNode, li = s.isCollapsed && (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('li');
    if (li && cuerpo.contains(li)) {
      if (li.hasAttribute('data-sin-vineta')) {
        const r = document.createRange(); r.setStart(li, 0); r.setEnd(n, s.anchorOffset);
        if (!r.toString().replace(/​/g, '') && !r.cloneContents().querySelector('img')) {
          e.preventDefault(); li.removeAttribute('data-sin-vineta');
          let x = li; while (x.localName === 'li') x = subirNivel(x, x === li); // hasta salir de la lista
          return;
        }
      } else if (!li.querySelector('img,ul,ol') && !propios(li).some((t) => t.data.replace(/​/g, ''))) {
        e.preventDefault(); li.setAttribute('data-sin-vineta', ''); changed(); estadoBarra(); return;
      }
    }
  }
  if (e.key === 'Backspace' && !cmd && !e.altKey) { // como en Word: al principio del primer elemento quita la viñeta (Chrome no hacía nada o lo pegaba al párrafo de arriba)
    const s = getSelection(), n = s.anchorNode, li = s.isCollapsed && (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('li');
    if (li && !li.previousElementSibling && !li.parentElement.closest('li') && cuerpo.contains(li)) { // anidadas: lo de Chrome (sube al de arriba)
      const r = document.createRange(); r.setStart(li, 0); r.setEnd(n, s.anchorOffset);
      if (!r.toString() && !r.cloneContents().querySelector('img')) { e.preventDefault(); subirNivel(li); return; }
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !cmd && !e.altKey && !e.isComposing) { // como en Word: Intro en un elemento vacío sale de la lista (Chrome no lo ve vacío si guarda el hueco invisible ​ del estilo y crea otro)
    const s = getSelection(), n = s.anchorNode, li = s.isCollapsed && (n?.nodeType === 3 ? n.parentElement : n)?.closest?.('li');
    if (li && cuerpo.contains(li) && !li.querySelector('img,ul,ol') && !propios(li).some((t) => t.data.replace(/​/g, ''))) {
      e.preventDefault(); subirNivel(li); return; // anidado: sube un nivel; de primer nivel: pasa a párrafo
    }
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !cmd && !e.altKey) { // cursor pegado a una pizarra: no se la lleva (ver beforeinput)
    const s = getSelection(), n = s.rangeCount && s.isCollapsed && bloqueDe(s.anchorNode);
    if (n) {
      const r = document.createRange(), atras = e.key === 'Backspace';
      if (atras) { r.setStart(n, 0); r.setEnd(s.anchorNode, s.anchorOffset); } else { r.setStart(s.anchorNode, s.anchorOffset); r.setEnd(n, n.childNodes.length); }
      if (!r.toString() && (atras ? n.previousElementSibling : n.nextElementSibling)?.matches('.esquema')) e.preventDefault();
    }
    return;
  }
  if (!cmd) return;
  const S = e.shiftKey, A = e.altKey, c = e.code;
  let ok = true;
  if (!A && !S && k === 'k') abrir(ddEnlace.panel, false);
  else if (!A && !S && k === 'a') { const r = document.createRange(); r.selectNodeContents(cuerpo); const g = getSelection(); g.removeAllRanges(); g.addRange(r); } // explícito: ⌘A en Chrome dejaba la selección vacía junto a pizarras
  else if (S && k === 'x') exec('strikeThrough');
  else if (!S && !A && 'biu'.includes(k) && k.length === 1) exec({ b: 'bold', i: 'italic', u: 'underline' }[k]); // por exec: el nativo tampoco los quitaba en la línea vacía
  else if (A && /^Digit[0-3]$/.test(c)) exec('formatBlock', ['p', 'h1', 'h2', 'h3'][+c[5]]); // code, no key: con ⌥ la tecla cambia
  else if (S && !A && c === 'Digit7') exec('insertOrderedList');
  else if (S && !A && c === 'Digit8') exec('insertUnorderedList');
  else if (S && !A && c === 'Digit9') casillas();
  else if (!S && (c === 'BracketRight' || e.key === ']')) exec('indent');
  else if (!S && (c === 'BracketLeft' || e.key === '[')) exec('outdent');
  else if (S && !A && (c === 'Period' || c === 'Comma')) moverTam(c === 'Period' ? 1 : -1);
  else if (S && !A && ['l', 'e', 'r'].includes(k)) exec({ l: 'justifyLeft', e: 'justifyCenter', r: 'justifyRight' }[k]);
  else if (S && !A && k === 'v') pegar(false);
  else if (e.key === '\\' || c === 'Backslash') quitarFormato(); // también con ⌥: en el Mac español «\» es ⌥º
  else ok = false;
  if (ok) e.preventDefault();
});
// Una pizarra solo se elimina con clic derecho → «Eliminar pizarra»: ningún borrado por teclado, cortar ni escribir encima de una selección que la abarque se la lleva.
const bloqueDe = (n) => { while (n && n.parentNode !== cuerpo) n = n.parentNode; return n; };
const tocaPizarra = (r) => !!r && [...cuerpo.querySelectorAll('.esquema')].some((p) => r.intersectsNode(p));
cuerpo.addEventListener('beforeinput', (e) => {
  if (enEsquema(e) || !/^(delete|insert)/.test(e.inputType)) return;
  const t = e.getTargetRanges()[0], g = getSelection(), r = t && document.createRange();
  if (r) { r.setStart(t.startContainer, t.startOffset); r.setEnd(t.endContainer, t.endOffset); }
  if (tocaPizarra(r) || (g.rangeCount && tocaPizarra(g.getRangeAt(0)))) e.preventDefault();
});
cuerpo.addEventListener('blur', cerrarSlash);
cuerpo.addEventListener('click', (e) => {
  if (enEsquema(e)) return;
  const a = e.target.closest('a');
  if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); return; }
  const li = e.target.closest('ul.tareas > li');
  if (li && e.clientX - li.getBoundingClientRect().left < 26) { li.dataset.hecho = li.dataset.hecho === 'true' ? 'false' : 'true'; changed(); }
});
cuerpo.addEventListener('paste', (e) => {
  if (enEsquema(e)) return;
  e.preventDefault();
  const t = e.clipboardData.getData('text/plain'), img = [...e.clipboardData.files].find((f) => f.type.startsWith('image/') || esHeic(f));
  if (img && !t.trim()) insertarImagen(img); // captura o foto copiada (Word y Excel copian además una imagen del texto: ahí gana el texto)
  else document.execCommand('insertHTML', false, textoAHtml(t));
});

// Imágenes: van dentro de la nota como data: URL, reducidas para que la nota no pase el límite de 20 MB del servidor.
const IMG_MAX = 1600;
async function insertarImagen(archivo) {
  let url;
  try { archivo = await sinHeic(archivo); } catch (e) { return aviso(e.message); }
  try {
    const bm = await createImageBitmap(archivo), k = Math.min(1, IMG_MAX / Math.max(bm.width, bm.height)); // lado mayor: una foto muy alta también pesaba de más
    const c = el('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close();
    url = c.toDataURL('image/webp', 0.85); // se recodifica siempre: nunca entra un SVG ni un archivo tal cual
  } catch { return aviso('No se ha podido leer esa imagen (prueba con PNG o JPG).'); }
  foco();
  document.execCommand('insertHTML', false, `<img src="${url}" alt="">`);
}
function elegirImagen() {
  const i = el('input'); i.type = 'file'; i.accept = 'image/*,.heic,.heif'; i.multiple = true;
  i.addEventListener('change', async () => { for (const f of i.files) await insertarImagen(f); });
  i.click();
}
// Como en Word, la foto con ajuste izq/der se ancla al principio de su párrafo: un float se coloca en la línea de su ancla y, en medio del texto, quedaría empujado hacia abajo.
const parrafoDe = (n) => { const b = (n.nodeType === 1 ? n : n.parentElement)?.closest(BLOQUE); return b && b !== cuerpo && cuerpo.contains(b) && !b.closest('.esquema') ? b : null; };
function anclarImg(img) {
  if (!/^(izq|der)$/.test(img.dataset.ajuste) || !cuerpo.contains(img) || img.closest('.esquema')) return;
  const sel = getSelection(), r = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null, b = parrafoDe(img);
  if (!b) { const p = el('p'); img.before(p); p.append(img); } // suelta en #cuerpo: su propio párrafo
  else if (b.firstChild !== img) b.prepend(img);
  if (r && cuerpo.contains(r.startContainer) && !img.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); } // el rango clonado es vivo: sigue al texto al mover
}
// Tamaño de las fotos, como en Word: clic → marco con asa en la esquina; arrastrar cambia el ancho y el alto sigue la proporción.
// El marco y la barra de ajuste viven fuera de la nota para no guardarse con ella.
const marcoImg = el('div', 'marco-img'), asaImg = el('div', 'asa-img'); marcoImg.hidden = true; marcoImg.append(asaImg); document.body.append(marcoImg);
const AJUSTES = [[null, 'imgLinea', 'En línea con el texto'], ['izq', 'imgIzq', 'Cuadrado a la izquierda: texto a la derecha'], ['der', 'imgDer', 'Cuadrado a la derecha: texto a la izquierda'], ['centro', 'imgCentro', 'Arriba y abajo: imagen sola en su línea, centrada']];
const barraImg = el('div', 'flota barra-img'); barraImg.hidden = true; barraImg.setAttribute('role', 'toolbar'); barraImg.setAttribute('aria-label', 'Ajuste de la imagen');
const botonesAjuste = AJUSTES.map(([val, ic, label]) => {
  const b = tbtn(label, svg(ICON[ic]), () => {
    if (!imgSel) return;
    if (val) imgSel.dataset.ajuste = val; else delete imgSel.dataset.ajuste;
    const max = cuerpo.clientWidth * 0.6; // al lado del texto, que quepan palabras
    if (val === 'izq' || val === 'der') { if (imgSel.getBoundingClientRect().width > max) imgSel.style.width = Math.round(max) + 'px'; }
    anclarImg(imgSel); changed(); marcarImg(imgSel);
  });
  b.dataset.ajuste = val || ''; return b;
});
// Pizarra pequeña al lado de la foto: va justo antes del bloque de la foto y flota al mismo lado, así quedan juntas y el texto las rodea
const bPizarraImg = tbtn('Pizarra pequeña al lado de la foto', svg(ICON.esquema), () => {
  const img = imgSel; if (!img) return;
  if (!/^(izq|der)$/.test(img.dataset.ajuste)) botonesAjuste[1].click(); // en línea o centrada: primero a la izquierda
  let b = img; while (b.parentElement !== cuerpo) b = b.parentElement;
  marcarImg(null); insertarEsquema(cuerpo, { ajuste: img.dataset.ajuste, antesDe: b }); changed();
});
barraImg.append(...botonesAjuste, bPizarraImg); document.body.append(barraImg);
let imgSel = null;
function marcarImg(img) {
  imgSel = img?.isConnected ? img : null; marcoImg.hidden = barraImg.hidden = !imgSel; if (!imgSel) return;
  const r = imgSel.getBoundingClientRect();
  Object.assign(marcoImg.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  botonesAjuste.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ajuste === (imgSel.dataset.ajuste || ''))));
  const h = barraImg.offsetHeight, arriba = r.top - h - 8 >= 8;
  barraImg.style.transformOrigin = arriba ? 'bottom left' : 'top left';
  Object.assign(barraImg.style, { top: (arriba ? r.top - h - 8 : r.bottom + 8) + 'px', left: Math.max(8, Math.min(r.left, innerWidth - barraImg.offsetWidth - 8)) + 'px' });
}
// Arrastrar la foto a otro punto del texto: línea guía en el caret, Esc cancela, 4 px de umbral para que un clic siga seleccionando.
const guiaImg = el('div', 'guia-img'); guiaImg.hidden = true; document.body.append(guiaImg);
function arrastrarImg(e) {
  const img = imgSel, x0 = e.clientX, y0 = e.clientY; let vivo = false, dest = null;
  const hueco = (ev) => {
    const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY), n = r?.startContainer, base = n && (n.nodeType === 1 ? n : n.parentElement);
    return base && cuerpo.contains(base) && !base.closest('.esquema') && !img.contains(n) ? r : null;
  };
  const mover = (ev) => {
    if (!vivo) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      vivo = true; img.classList.add('moviendo'); document.body.classList.add('arrastrando-img'); getSelection().removeAllRanges();
    }
    dest = hueco(ev); guiaImg.hidden = !dest; if (!dest) return;
    const bl = /^(izq|der)$/.test(img.dataset.ajuste) && parrafoDe(dest.startContainer); // con ajuste, la guía va al principio del párrafo
    let q = bl ? null : dest.getClientRects()[0];
    if (bl) { const b = bl.getBoundingClientRect(); q = { left: b.left, top: b.top, height: Math.min(b.height, 24) }; }
    if (!q) { const b = (dest.startContainer.nodeType === 1 ? dest.startContainer : dest.startContainer.parentElement).getBoundingClientRect(); q = { left: b.left, top: b.top, height: Math.min(b.height, 24) }; }
    Object.assign(guiaImg.style, { left: q.left + 'px', top: q.top + 'px', height: q.height + 'px' });
  };
  const fin = (ev) => {
    document.removeEventListener('pointermove', mover); document.removeEventListener('pointerup', fin); document.removeEventListener('pointercancel', fin); document.removeEventListener('keydown', esc, true);
    guiaImg.hidden = true; img.classList.remove('moviendo'); document.body.classList.remove('arrastrando-img');
    if (vivo && ev && ev.type === 'pointerup' && dest) { dest.insertNode(img); anclarImg(img); changed(); }
    marcarImg(img);
  };
  const esc = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); dest = null; fin(); } };
  document.addEventListener('pointermove', mover); document.addEventListener('pointerup', fin); document.addEventListener('pointercancel', fin); document.addEventListener('keydown', esc, true);
}
document.addEventListener('pointerdown', (e) => {
  if (e.target === asaImg || barraImg.contains(e.target)) return;
  const img = e.target.closest?.('#cuerpo img'); marcarImg(img && !img.closest('.esquema') ? img : null);
  if (imgSel && e.button === 0) arrastrarImg(e);
});
cuerpo.addEventListener('dragstart', (e) => { if (e.target.tagName === 'IMG') e.preventDefault(); }); // el arrastre nativo duplicaría la foto
addEventListener('scroll', () => marcarImg(imgSel), true);
addEventListener('resize', () => marcarImg(imgSel));
cuerpo.addEventListener('input', () => marcarImg(imgSel));
cuerpo.addEventListener('keydown', (e) => {
  if (!imgSel) return;
  if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); imgSel.remove(); marcarImg(null); changed(); }
  else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { // ⌥↑/⌥↓: al párrafo anterior o siguiente
    e.preventDefault();
    let bloque = imgSel; while (bloque.parentElement !== cuerpo) bloque = bloque.parentElement;
    const arriba = e.key === 'ArrowUp', t = arriba ? bloque.previousElementSibling : bloque.nextElementSibling; if (!t) return;
    if (bloque === imgSel || t.matches('.esquema')) arriba ? t.before(imgSel) : t.after(imgSel); else arriba ? t.append(imgSel) : t.prepend(imgSel);
    anclarImg(imgSel);
    if (bloque !== imgSel && !bloque.childNodes.length) bloque.remove();
    changed(); marcarImg(imgSel); imgSel.scrollIntoView({ block: 'nearest' });
  }
  else if (!['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) marcarImg(null);
});
asaImg.addEventListener('pointerdown', (e) => {
  e.preventDefault(); asaImg.setPointerCapture(e.pointerId);
  const img = imgSel, x0 = e.clientX, w0 = img.getBoundingClientRect().width, max = cuerpo.clientWidth * (/^(izq|der)$/.test(img.dataset.ajuste) ? 0.6 : 1);
  const mover = (ev) => { img.style.width = Math.round(Math.min(max, Math.max(40, w0 + ev.clientX - x0))) + 'px'; marcarImg(img); };
  asaImg.addEventListener('pointermove', mover);
  asaImg.addEventListener('lostpointercapture', () => { asaImg.removeEventListener('pointermove', mover); if (img.getBoundingClientRect().width !== w0) changed(); }, { once: true });
});
const imagenesDe = (e) => [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/') || esHeic(f));
cuerpo.addEventListener('dragover', (e) => { if (!enEsquema(e) && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
cuerpo.addEventListener('drop', async (e) => {
  const fs = imagenesDe(e); if (enEsquema(e) || !fs.length) return;
  e.preventDefault();
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY); // suelta la imagen donde está el ratón
  if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); rango = r.cloneRange(); }
  for (const f of fs) await insertarImagen(f);
});
const textoAHtml = (t) => esc(t.replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');

// «Pegar» del menú: el HTML del portapapeles es ajeno; solo quedan las etiquetas de la barra y enlaces http(s)/mailto, sin atributos ni estilos.
const PERMITIDAS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'A', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH']);
const FUERA = 'script,style,iframe,frame,object,embed,svg,math,template,noscript,meta,link,title,head,img,picture,video,audio,canvas,form,input,button,select,textarea';
function limpiarHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'); // documento inerte: no ejecuta ni carga nada
  doc.body.querySelectorAll(FUERA).forEach((n) => n.remove());
  (function limpiar(padre) {
    for (const n of [...padre.childNodes]) {
      if (n.nodeType === 8) { n.remove(); continue; }
      if (n.nodeType !== 1) continue;
      limpiar(n);
      let t = /^H[4-6]$/.test(n.tagName) ? 'H3' : n.tagName === 'DIV' ? 'P' : n.tagName;
      if (t === 'B' && /font-weight:\s*(normal|400)/.test(n.getAttribute('style') || '')) t = ''; // Google Docs envuelve todo en <b style="font-weight:normal">
      const href = (t === 'A' && n.getAttribute('href') || '').trim();
      if (t === 'A' && !/^(https?:|mailto:)/i.test(href)) t = '';
      if (!PERMITIDAS.has(t)) { n.replaceWith(...n.childNodes); continue; }
      const nuevo = doc.createElement(t); nuevo.append(...n.childNodes);
      if (href) nuevo.setAttribute('href', href);
      n.replaceWith(nuevo);
    }
  })(doc.body);
  return doc.body.innerHTML;
}
async function pegar(conFormato) {
  let html = '', texto = '', imagen = null;
  try {
    for (const it of await navigator.clipboard.read()) {
      const leer = async (t) => (it.types.includes(t) ? (await it.getType(t)).text() : '');
      texto ||= await leer('text/plain');
      if (!conFormato) continue;
      html ||= await leer('text/html');
      const ti = it.types.find((t) => t.startsWith('image/'));
      if (ti && !imagen) imagen = await it.getType(ti);
    }
  } catch { return aviso('El navegador no ha dejado leer el portapapeles. Permite el acceso o usa ⌘V.'); }
  if (imagen && !texto.trim()) return insertarImagen(imagen);
  if (!html && !texto) return;
  foco();
  document.execCommand('insertHTML', false, html ? limpiarHtml(html) : textoAHtml(texto));
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform), atajo = (k) => (MAC ? '⌘' : 'Ctrl+') + k;
const orden = (c) => () => { foco(); document.execCommand(c); };
function palabraEn(x, y) { // palabra bajo el ratón, para «Añadir al diccionario»
  const r = document.caretRangeFromPoint(x, y), n = r?.startContainer;
  if (n?.nodeType !== 3) return '';
  const L = /[\p{L}\p{M}'’-]/u, d = n.data; let a = r.startOffset, z = a;
  while (a > 0 && L.test(d[a - 1])) a--;
  while (z < d.length && L.test(d[z])) z++;
  return d.slice(a, z).replace(/^['’-]+|['’-]+$/g, '');
}
cuerpo.addEventListener('contextmenu', (e) => {
  const pz = e.target.closest?.('.esquema');
  if (pz && e.target.closest('[contenteditable]') !== pz) return; // escribiendo en una tarjeta: menú del sistema
  e.preventDefault(); closePanels(); cerrarSlash();
  if (pz) {
    const cmd = (que) => () => pz.dispatchEvent(new CustomEvent('esquema:cmd', { detail: { que } })), q = { n: 0 };
    pz.dispatchEvent(new CustomEvent('esquema:cmd', { detail: q })); // solo para leer cuántos nodos hay seleccionados
    return showMenu(e.clientX, e.clientY, [
      ['Cortar', cmd('cortar'), { atajo: atajo('X'), off: !q.n }],
      ['Copiar', cmd('copiar'), { atajo: atajo('C'), off: !q.n }],
      ['Pegar', cmd('pegar'), { atajo: atajo('V') }],
      null,
      ['Pizarra grande (ancho completo)', cmd('grande')],
      ['Pequeña a la izquierda', cmd('izq')],
      ['Pequeña a la derecha', cmd('der')],
      null,
      ['Eliminar pizarra', () => eliminarPizarra(pz)],
    ]);
  }
  const s = getSelection(), hay = !s.isCollapsed && cuerpo.contains(s.anchorNode), w = window.nimbo && palabraEn(e.clientX, e.clientY), c = celdaDe(e.target);
  const op = (o) => () => tablaOp(c, o);
  showMenu(e.clientX, e.clientY, [
    ['Cortar', orden('cut'), { atajo: atajo('X'), off: !hay }],
    ['Copiar', orden('copy'), { atajo: atajo('C'), off: !hay }],
    ['Pegar', () => pegar(true)],
    ['Pegar sin formato', () => pegar(false), { atajo: atajo('V') }],
    null,
    ['Eliminar', orden('delete'), { off: !hay }],
    ['Seleccionar todo', orden('selectAll'), { atajo: atajo('A') }],
    ...(c ? [null, ['Insertar fila encima', op('filaArriba')], ['Insertar fila debajo', op('filaAbajo')], ['Insertar columna a la izquierda', op('colIzq')], ['Insertar columna a la derecha', op('colDer')],
      null, ['Eliminar fila', op('quitarFila')], ['Eliminar columna', op('quitarCol')], ['Eliminar tabla', op('quitarTabla')]] : []),
    ...(w ? [null, [`Añadir «${w}» al diccionario`, () => window.nimbo.aprender(w)]] : []), // solo en la app de escritorio
  ]);
});
async function eliminarPizarra(pz) {
  if (!(await confirmar('¿Eliminar esta pizarra?', 'Se borran todas sus tarjetas y flechas.', 'Eliminar'))) return;
  pz.remove(); changed();
  document.dispatchEvent(new CustomEvent('esquema:seleccion', { detail: { tipo: null, n: 0, valores: null } })); // vuelve la barra normal
}

/* ---------- Ayuda de atajos (⌘') y saltar a una nota (⌘O): <dialog> modales ---------- */
function modal(id, etiqueta, ...hijos) {
  const d = el('dialog'); d.id = id; d.setAttribute('aria-label', etiqueta); d.append(...hijos); document.body.append(d);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // clic en el fondo
  return d;
}
const abrirModal = (d, anim) => { d.classList.toggle('sin-anim', !anim); d.showModal(); }; // anim=false cuando se abre con el teclado

// Una sola tabla, escrita con los símbolos del Mac; en Windows se muestra Ctrl+ / Alt+ / Mayús+ (⌃⌘ = Ctrl+Alt)
const AYUDA = [
  ['Documento', [
    ['⌥⌘0', 'Texto normal'], ['⌥⌘1 / 2 / 3', 'Título 1, 2 y 3'], ['⌘B / ⌘I / ⌘U', 'Negrita, cursiva y subrayado'], ['⇧⌘X', 'Tachado'], ['⌘K', 'Enlace'],
    ['⇧⌘7 / 8 / 9', 'Lista numerada, viñetas y casillas'], ['Tab / ⇧Tab', 'Bajar o subir un nivel en una lista; en una tabla, celda siguiente o anterior'], ['⌘] / ⌘[', 'Aumentar o reducir la sangría'],
    ['⇧⌘. / ⇧⌘,', 'Aumentar o reducir el tamaño de letra'], ['⇧⌘L / E / R', 'Alinear a izquierda, centro y derecha'], ['⇧⌘V', 'Pegar sin formato'],
    ['⌘\\', 'Quitar formato'], ['/', 'Comandos (títulos, listas, esquema…)'], ['⌘Z / ⇧⌘Z', 'Deshacer y rehacer'],
  ]],
  ['Pizarra', [
    ['Doble clic', 'Crear una tarjeta en el vacío'], ['T / R / O / N', 'Texto, tarjeta, círculo y pósit en el ratón'], ['Tab', 'Tarjeta hija'], ['⇧Intro', 'Tarjeta hermana'],
    ['Intro / F2', 'Editar la seleccionada'], ['⌘D', 'Duplicar'], ['⌘C / ⌘X / ⌘V', 'Copiar, cortar y pegar'], ['Supr', 'Borrar la selección'], ['⌘A', 'Seleccionar todo'],
    ['⇧⌘. / ⇧⌘,', 'Tamaño de letra de las tarjetas'], ['Flechas / ⇧ + flechas', 'Mover 10 px / 1 px'], ['⇧1 / ⇧0', 'Ajustar a todo / zoom al 100 %'],
    ['⌘ + / ⌘ −', 'Acercar y alejar'], ['⌘ + rueda', 'Zoom (o pellizco)'], ['⌘Z / ⇧⌘Z', 'Deshacer y rehacer'], ['Esc', 'Salir de la edición o quitar la selección'],
  ]],
  ['App', [
    ['⌘O', 'Ir a una nota'], ['⌘N', 'Nota nueva'], ['⌘F', 'Buscar en la nota'], ['⌃⌘S', 'Mostrar u ocultar la barra lateral'], ["⌘'", 'Esta ayuda'], ['Esc', 'Cerrar'],
  ]],
];
const teclaWin = (t) => {
  const m = /^[⌃⌥⇧⌘]+/.exec(t)?.[0] || '', r = t.slice(m.length), p = [];
  if (/[⌘⌃]/.test(m)) p.push('Ctrl'); if (m.includes('⌥') || (m.includes('⌃') && m.includes('⌘'))) p.push('Alt'); if (m.includes('⇧')) p.push('Mayús');
  return p.length ? p.join('+') + (r[0] === ' ' ? '' : '+') + r : t;
};
let ayuda;
function abrirAyuda(anim) {
  if (!ayuda) {
    const h = el('h2'), cols = el('div', 'ayuda-cols'), pie = el('p', 'ayuda-pie'); h.textContent = 'Atajos de teclado'; pie.textContent = 'Esc para cerrar';
    for (const [nombre, filas] of AYUDA) {
      const sec = el('section'), t = el('h3'), dl = el('dl'); t.textContent = nombre;
      for (const [k, txt] of filas) {
        const f = el('div'), dt = el('dt'), ds = el('dd'); dt.textContent = txt;
        k.split(' / ').forEach((x) => { const kb = el('kbd'); kb.textContent = MAC ? x : teclaWin(x); ds.append(kb); });
        f.append(dt, ds); dl.append(f);
      }
      sec.append(t, dl); cols.append(sec);
    }
    ayuda = modal('ayuda', 'Atajos de teclado', h, cols, pie);
  }
  abrirModal(ayuda, anim);
}
const bAyuda = tbtn('Atajos de teclado', '<span class="letra">?</span>', () => abrirAyuda(true), atajo("'"));
bAyuda.setAttribute('aria-label', `Atajos de teclado (${atajo("'")})`); bAyuda.classList.add('ayuda-btn');
$('#barra').insertBefore(bAyuda, estado);

let irA;
const notasDe = (n = tree, pref = '') => [...n.notas.map((x) => pref + x), ...n.carpetas.flatMap((c) => notasDe(c, pref + c.name + '/'))];
function abrirIr(anim) {
  if (!irA) {
    const inp = el('input'), lista = el('ul'), nada = el('p', 'ninguna'); let res = [], cur = 0;
    inp.type = 'text'; inp.placeholder = 'Ir a una nota…'; inp.spellcheck = false; inp.autocomplete = 'off'; inp.setAttribute('aria-label', 'Buscar una nota');
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-expanded', 'true'); inp.setAttribute('aria-controls', 'ir-lista');
    lista.id = 'ir-lista'; lista.setAttribute('role', 'listbox'); lista.setAttribute('aria-label', 'Notas'); nada.textContent = 'Ninguna nota coincide';
    const marcar = () => {
      [...lista.children].forEach((li, k) => li.setAttribute('aria-selected', k === cur));
      inp.setAttribute('aria-activedescendant', res.length ? 'ir-' + cur : ''); lista.children[cur]?.scrollIntoView({ block: 'nearest' });
    };
    const elegir = (k) => { const r = res[k]; if (!r) return; irA.close(); openNote(r.p).then(() => cuerpo.focus()); };
    const pintar = () => {
      const ws = norm(inp.value).split(/\s+/).filter(Boolean), todo = (t) => ws.every((w) => t.includes(w));
      res = notasDe().map((p) => ({ p, n: norm(p), b: norm(base(p)) })).filter((o) => todo(o.n)).sort((a, b) => todo(b.b) - todo(a.b)).slice(0, 50); // nombre antes que solo carpeta
      cur = 0; nada.hidden = !!res.length; lista.hidden = !res.length;
      lista.replaceChildren(...res.map(({ p }, k) => {
        const li = el('li', 'opcion'), a = el('span', 'nom'), c = el('span', 'carp');
        li.id = 'ir-' + k; li.setAttribute('role', 'option'); a.textContent = base(p); c.textContent = p.split('/').slice(0, -1).join(' / ');
        li.append(a, c); li.addEventListener('click', () => elegir(k)); return li;
      }));
      marcar();
    };
    inp.addEventListener('input', pintar);
    inp.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const mov = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (mov && res.length) { e.preventDefault(); cur = (cur + mov + res.length) % res.length; marcar(); }
      else if (e.key === 'Enter') { e.preventDefault(); elegir(cur); }
    });
    irA = modal('ir', 'Ir a una nota', inp, lista, nada); irA.pintar = () => { inp.value = ''; pintar(); };
  }
  irA.pintar(); abrirModal(irA, anim);
}

/* ---------- Buscar en la nota (⌘F) ---------- */
// Resalta con la CSS Custom Highlight API: no toca la selección ni el DOM de la nota. Ranges de todas las coincidencias + la actual.
const bus = { rs: [], i: 0 };
const barraBuscar = el('div', 'buscar'), inBuscar = el('input'), cuenta = el('span', 'cuenta');
barraBuscar.hidden = true; barraBuscar.setAttribute('role', 'search'); barraBuscar.setAttribute('aria-label', 'Buscar en la nota');
inBuscar.type = 'text'; inBuscar.placeholder = 'Buscar'; inBuscar.spellcheck = false; inBuscar.autocomplete = 'off'; inBuscar.setAttribute('aria-label', 'Buscar en la nota');
cuenta.setAttribute('aria-live', 'polite');
barraBuscar.append(inBuscar, cuenta, tbtn('Anterior', svg(ICON.arriba, 16), () => saltarBuscar(-1), '⇧Intro'), tbtn('Siguiente', svg(ICON.chev, 16), () => saltarBuscar(1), 'Intro'), tbtn('Cerrar', svg(ICON.cerrar, 16), cerrarBuscar, 'Esc'));
$('#barra').append(barraBuscar);
// Sin acentos ni mayúsculas carácter a carácter (NFD[0]): el texto conserva su longitud y los índices valen para el original.
// shortcut: una «e» + acento combinado suelto (NFD en origen) no casa con «e»; ocurre rara vez en texto pegado
const plano = (t) => t.replace(/[^]/g, (c) => c.normalize('NFD')[0].toLowerCase()[0]);
function hallar(q) {
  const nq = plano(q), tw = document.createTreeWalker(cuerpo, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.esquema') ? 2 : 1) });
  const nodos = []; let txt = '', prev = null; // nodos: [inicio en txt, nodo]; entre bloques distintos va un salto de línea para no casar entre párrafos
  for (let n; (n = tw.nextNode());) {
    const b = n.parentElement.closest('p,h1,h2,h3,li,blockquote,div');
    if (prev && b !== prev) txt += '\n';
    nodos.push([txt.length, n]); txt += plano(n.data); prev = b;
  }
  const en = (i) => { let k = nodos.length - 1; while (k > 0 && nodos[k][0] > i) k--; return nodos[k]; };
  const rs = [];
  for (let i = txt.indexOf(nq); i >= 0 && nq; i = txt.indexOf(nq, i + nq.length)) {
    const [a, na] = en(i), [z, nz] = en(i + nq.length - 1), r = document.createRange();
    r.setStart(na, i - a); r.setEnd(nz, i + nq.length - z); rs.push(r);
  }
  return rs;
}
function pintarBuscar() {
  const n = bus.rs.length, act = new Highlight(...bus.rs.slice(bus.i, bus.i + 1)); act.priority = 1;
  cuenta.textContent = !inBuscar.value ? '' : n ? `${bus.i + 1} de ${n}` : 'Sin resultados';
  CSS.highlights.set('buscar', new Highlight(...bus.rs)); CSS.highlights.set('buscar-actual', act);
}
function verActual() {
  const r = bus.rs[bus.i]?.getBoundingClientRect(); if (!r) return;
  if (r.top < $('#barra').getBoundingClientRect().bottom + 24 || r.bottom > innerHeight - 24) $('#main').scrollBy({ top: r.top - innerHeight / 2 });
}
function refrescarBuscar(nuevo) { // nuevo: cambió lo escrito (salta a la primera coincidencia desde el cursor); si no, cambió la nota y se mantiene el índice
  bus.rs = inBuscar.value ? hallar(inBuscar.value) : [];
  if (nuevo) { const k = rango ? bus.rs.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_START, rango) >= 0) : 0; bus.i = Math.max(0, k); }
  else bus.i = Math.min(bus.i, Math.max(0, bus.rs.length - 1));
  pintarBuscar(); if (nuevo) verActual();
}
function saltarBuscar(d) { const n = bus.rs.length; if (!n) return; bus.i = (bus.i + d + n) % n; pintarBuscar(); verActual(); }
function abrirBuscar() {
  const s = getSelection(), t = !s.isCollapsed && cuerpo.contains(s.anchorNode) && s.toString();
  barraBuscar.hidden = false; if (t && !t.includes('\n')) inBuscar.value = t;
  inBuscar.focus(); inBuscar.select(); refrescarBuscar(true);
}
function cerrarBuscar() {
  barraBuscar.hidden = true; bus.rs = []; CSS.highlights.delete('buscar'); CSS.highlights.delete('buscar-actual');
  foco(); // vuelve a la nota con la selección que tenía (rango)
}
inBuscar.addEventListener('input', () => refrescarBuscar(true));
inBuscar.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter') { e.preventDefault(); saltarBuscar(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Escape') { e.preventDefault(); cerrarBuscar(); }
});
cuerpo.addEventListener('input', () => { if (!barraBuscar.hidden) refrescarBuscar(false); });

/* ---------- Arranque ---------- */
$('#lateral-top').append(botonAnadir('', ''));
// Selector de bóveda (abajo del todo, como Obsidian). Sin el puente de Electron solo muestra el nombre.
{
  const pie = $('#boveda'), nom = info.nombre || 'Apuntes';
  if (!window.nimbo?.bovedas) { const n = el('span', 'boveda-nombre'); n.textContent = nom; pie.replaceChildren(n); }
  else {
    const b = el('button', 'boveda-btn abre-menu'); b.type = 'button'; b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = svg(ICON_CARPETA, 16) + '<span class="txt"></span>' + svg('M6 15l6-6 6 6', 14); b.querySelector('.txt').textContent = nom; b.title = 'Cambiar de bóveda';
    b.addEventListener('click', async () => {
      if (!menu.hidden && disparador === b) return hideMenu();
      const { actual, lista } = await window.nimbo.bovedas(), r = b.getBoundingClientRect();
      showMenu(r.left, r.top - 4, [...lista.map((v) => [v.nombre, () => v.ruta !== actual && window.nimbo.abrirBoveda(v.ruta), { icono: ICON_CARPETA, marcada: v.ruta === actual }]), null,
        ['Abrir o crear otra…', () => window.nimbo.otraBoveda(), { icono: 'M12 5v14M5 12h14' }]], { disparador: b, arriba: true });
    });
    pie.replaceChildren(b);
  }
  pie.append(botonGlobal);
}
const ATAJO_LATERAL = MAC ? '⌃⌘S' : 'Ctrl+Alt+S', ICONO_LATERAL = 'M4 5h16v14H4zM9 5v14';
$('#lateral-top').append(miniBtn('ocultar', `Ocultar barra lateral (${ATAJO_LATERAL})`, ICONO_LATERAL, () => alternarLateral()));
const btnMostrar = miniBtn('mostrar', `Mostrar barra lateral (${ATAJO_LATERAL})`, ICONO_LATERAL, () => alternarLateral());
document.body.append(btnMostrar);
$('#primera-nota').addEventListener('click', () => startCreate('nota', ''));
await loadTree();
const ultima = store.get(CLAVE_ULTIMA, null);
const hayElemento = ({ tipo, path: p }) => { const t = p.split('/'), n = t.pop(); return n && t.reduce((x, c) => x?.carpetas.find((f) => f.name === c), tree)?.[{ nota: 'notas', pizarra: 'pizarras', pdf: 'pdfs' }[tipo]]?.includes(n); };
if (ultima?.path && hayElemento(ultima)) await abrirElemento(ultima.path, ultima.tipo);

/* Barra lateral: ancho ajustable arrastrando su borde; por debajo de 120 px se pliega del todo */
const tirador = $('#tirador');
function ponerLateral(w, guardar) {
  const plegada = w < 120, ancho = plegada ? 0 : Math.min(480, Math.max(160, Math.round(w)));
  document.body.classList.toggle('plegada', plegada);
  document.body.style.setProperty('--lateral', ancho + 'px');
  tirador.setAttribute('aria-valuenow', ancho);
  if (guardar) localStorage.setItem('lateral', ancho);
}
const anchoGuardado = localStorage.getItem('lateral');
ponerLateral(anchoGuardado === null ? 260 : +anchoGuardado);
tirador.addEventListener('pointerdown', (e) => { e.preventDefault(); tirador.setPointerCapture(e.pointerId); tirador.classList.add('activo'); document.body.classList.add('arrastrando'); });
tirador.addEventListener('pointermove', (e) => { if (tirador.hasPointerCapture(e.pointerId)) ponerLateral(e.clientX); });
tirador.addEventListener('pointerup', (e) => { tirador.classList.remove('activo'); document.body.classList.remove('arrastrando'); ponerLateral(e.clientX, true); });
tirador.addEventListener('dblclick', () => ponerLateral(260, true));
tirador.addEventListener('keydown', (e) => {
  const actual = parseInt(getComputedStyle(document.body).getPropertyValue('--lateral')) || 0;
  if (e.key === 'ArrowLeft') { e.preventDefault(); ponerLateral(actual - 20 < 160 ? 0 : actual - 20, true); }
  if (e.key === 'ArrowRight') { e.preventDefault(); ponerLateral(Math.max(160, actual + 20), true); }
});
// Botón y atajo ⌃⌘S (Mac) / Ctrl+Alt+S (Windows), con el foco donde sea: pliega del todo o recupera el último ancho
function alternarLateral() {
  if (document.body.classList.contains('plegada')) { ponerLateral(store.get('lateral-previo', 260), true); $('#lateral-top .ocultar').focus(); return; }
  store.set('lateral-previo', parseInt(getComputedStyle(document.body).getPropertyValue('--lateral')) || 260);
  ponerLateral(0, true); btnMostrar.focus();
}
// Atajos globales, en captura: también funcionan escribiendo dentro de una tarjeta de la pizarra (que corta la propagación)
document.addEventListener('keydown', (e) => {
  const cmd = e.metaKey || e.ctrlKey, S = e.shiftKey, A = e.altKey, k = e.key.toLowerCase(), c = e.code;
  if (c === 'KeyS' && (MAC ? e.ctrlKey && e.metaKey : e.ctrlKey && A)) { e.preventDefault(); alternarLateral(); return; }
  if (!cmd || document.querySelector('dialog[open]')) return;
  if (S && !A && (c === 'Period' || c === 'Comma') && esq?.tipo === 'nodos') { // letra de las tarjetas (también escribiendo en una; con palabras seleccionadas, solo esas)
    e.preventDefault(); e.stopPropagation(); tamTarjeta.mover(c === 'Period' ? 1 : -1); return;
  }
  if (A) return;
  if (!S && k === 'o') abrirIr(false);
  else if (!S && k === 'n' && !e.target.closest?.('input,textarea')) {
    if (document.body.classList.contains('plegada')) ponerLateral(store.get('lateral-previo', 260), true);
    startCreate('nota', current ? current.split('/').slice(0, -1).join('/') : '');
  } else if (!S && k === 'f' && current && kind === 'nota') abrirBuscar();
  else if (k === "'" || (k === '/' && c !== 'Digit7')) abrirAyuda(false); // ⇧⌘7 en teclado español también da «/»: es la lista numerada
  else return;
  e.preventDefault(); e.stopPropagation();
}, true);
