// Esquemas (mapas mentales) dentro del editor de notas. Parte visual; la lógica está en esquema-modelo.js.
import * as M from './esquema-modelo.js';

const montados = new WeakMap();
const instancias = new Set();
let dueno = null; // el esquema que ahora mismo tiene la selección (el que manda en la barra de arriba)
const esN = id => id[0] === 'n';
const PREFIJO = 'apuntes-esquema:v1:';
let copiado = null, cascada = 0; // portapapeles compartido entre pizarras de la página; cascada = pegados seguidos
const Z_MIN = 0.1, Z_MAX = 4;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const FORMA_TECLA = { t: 'texto', r: 'rect', o: 'circulo', n: 'nota' }; // letras de la pizarra → forma
const DIR = { t: [0, -1], b: [0, 1], l: [-1, 0], r: [1, 0] }; // hacia fuera de cada lado
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
// Barra de formas (arriba a la izquierda): cada botón crea esa forma en el centro de la vista.
const FORMAS_UI = [
  ['texto', 'Texto suelto', 'M6 6h12M12 6v13M9 19h6'],
  ['rect', 'Tarjeta', 'M6 7h12a2 2 0 012 2v6a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2z'],
  ['pildora', 'Píldora', 'M8 7h8a5 5 0 010 10H8A5 5 0 018 7z'],
  ['nota', 'Pósit', 'M4 5h16v10l-5 4H4z'],
  ['elipse', 'Elipse', 'M12 6c4.4 0 8 2.7 8 6s-3.6 6-8 6-8-2.7-8-6 3.6-6 8-6z'],
  ['rombo', 'Rombo', 'M12 4l8 8-8 8-8-8z'],
  ['circulo', 'Círculo (inicio o fin de BPMN)', 'M12 4a8 8 0 110 16 8 8 0 010-16z'],
];
const barraFormas = '<div class="es-formas" role="toolbar" aria-label="Añadir al esquema">' + FORMAS_UI.map(([f, n, d]) =>
  `<button type="button" data-forma="${f}" aria-label="Añadir: ${n}" title="${n}"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg></button>`).join('') + '</div>';

function montarUno(el) {
  if (montados.has(el)) return;
  let m = M.normalizar(el.getAttribute('data-esquema'));
  let sel = new Set(), editando = null, editNueva = false, antes = '', antesHtml = '', drag = null, ultimo = null, raton = null, sobre = false;
  const v = { x: 0, y: 0, z: 1 }, yo = {};
  let ultimaFirma = '';
  const cajas = new Map(), alturas = new Map(), anchos = new Map(), etqs = new Map();

  el.setAttribute('contenteditable', 'false');
  el.innerHTML = `<div class="es-lienzo" tabindex="0" role="application" aria-label="Esquema. Doble clic en el vacío, o las teclas T, R, O y N, crean una forma"><div class="es-capa"><svg class="es-svg"></svg></div><div class="es-marco"></div></div>
${barraFormas}
<div class="es-zoom"><button type="button" data-z="-" aria-label="Alejar">−</button><button type="button" data-z="0" class="es-pct" aria-label="Restablecer zoom al 100 %"></button><button type="button" data-z="+" aria-label="Acercar">+</button><button type="button" data-z="a" aria-label="Ajustar la vista a todo el esquema">Ajustar</button><button type="button" data-z="c" class="es-completo-btn" aria-label="Pantalla completa" title="Pantalla completa (Esc para salir)"></button></div>
<div class="es-alto" aria-label="Arrastra para cambiar el alto"></div>`;
  const $ = s => el.querySelector(s);
  const lienzo = $('.es-lienzo'), capa = $('.es-capa'), svg = $('.es-svg'), marco = $('.es-marco'), pct = $('.es-pct'), alto = $('.es-alto');

  const nodo = id => m.nodos.find(n => n.id === id);
  const flecha = id => m.flechas.find(f => f.id === id);
  const caja = n => ({ x: n.x, y: n.y, w: anchos.get(n.id) || n.w, h: alturas.get(n.id) || M.altoNodo(n) });
  const pt = e => { const r = lienzo.getBoundingClientRect(); return { x: (e.clientX - r.left - v.x) / v.z, y: (e.clientY - r.top - v.y) / v.z }; };
  const elEdit = id => (esN(id) ? cajas.get(id)?.firstChild : etqs.get(id));
  const selNodos = () => [...sel].filter(esN);

  // Clase, lado y medidas según m.ajuste (htmlParaGuardar no guarda clase extra: se recalcula al montar).
  function tamano() {
    const peq = !!m.ajuste;
    el.classList.toggle('pequena', peq);
    if (peq) { el.dataset.lado = m.ajuste; el.style.width = m.alto + 'px'; } else { delete el.dataset.lado; el.style.width = ''; }
    el.style.height = m.alto + 'px';
    if (peq !== tamano.peq) { const antes = tamano.peq; tamano.peq = peq; if (peq) ajustar(1); else if (antes) setTimeout(() => ajustar(1), 200); } // a grande: tras la transición, con su ancho real // al cambiar de tamaño la vista se quedaba centrada para el otro y las tarjetas fuera
  }
  function datos() { el.setAttribute('data-esquema', JSON.stringify(m)); }
  // ⌘Z lo lleva el historial de la nota (app.js): el input le avisa del cambio
  function commit() {
    datos(); el.dispatchEvent(new Event('input', { bubbles: true })); pintar();
  }

  // Geometría de una flecha. Curva: de la mitad del lado enfrentado de un nodo al del otro, con bezier.
  // Recta: de centro a centro, cortada en el borde de cada nodo (con los puntos de control en la propia recta).
  function trazo(f) {
    const a = caja(nodo(f.de)), b = caja(nodo(f.a));
    if (f.tipo === 'recta') {
      const p = f.desde ? M.puntoLado(a, f.desde) : M.puntoBorde(a, b.x + b.w / 2, b.y + b.h / 2);
      const q = f.hasta ? M.puntoLado(b, f.hasta) : M.puntoBorde(b, a.x + a.w / 2, a.y + a.h / 2);
      const en = t => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      return { p, q, c1: en(1 / 3), c2: en(2 / 3), mid: en(1 / 2) };
    }
    const dx = b.x + b.w / 2 - (a.x + a.w / 2), dy = b.y + b.h / 2 - (a.y + a.h / 2);
    const hor = Math.abs(dx) / ((a.w + b.w) / 2) >= Math.abs(dy) / ((a.h + b.h) / 2);
    const s = (hor ? dx : dy) >= 0 ? 1 : -1;
    // Lado de salida y de llegada: el elegido al arrastrar (f.desde / f.hasta) o el enfrentado
    const la = f.desde || (hor ? (s > 0 ? 'r' : 'l') : (s > 0 ? 'b' : 't')), lb = f.hasta || (hor ? (s > 0 ? 'l' : 'r') : (s > 0 ? 't' : 'b'));
    const p = M.puntoLado(a, la), q = M.puntoLado(b, lb);
    // Con enganches elegidos la curva sale hacia fuera de cada lado y se abre según la distancia (rodea si hace falta)
    const k = f.desde || f.hasta ? Math.max(50, Math.hypot(q.x - p.x, q.y - p.y) * 0.45) : Math.max(40, Math.abs(hor ? q.x - p.x : q.y - p.y) * 0.5);
    const c1 = { x: p.x + DIR[la][0] * k, y: p.y + DIR[la][1] * k }, c2 = { x: q.x + DIR[lb][0] * k, y: q.y + DIR[lb][1] * k };
    return { p, q, c1, c2, mid: { x: (p.x + q.x) / 8 + 3 * (c1.x + c2.x) / 8, y: (p.y + q.y) / 8 + 3 * (c1.y + c2.y) / 8 } };
  }
  const punta = (tip, d, col) => {
    const b = { x: tip.x - d.x * 10, y: tip.y - d.y * 10 }, n = { x: -d.y * 4.5, y: d.x * 4.5 };
    return `<path d="M${tip.x} ${tip.y}L${b.x + n.x} ${b.y + n.y}L${b.x - n.x} ${b.y - n.y}Z" fill="${col}"/>`;
  };

  function pintarFlechas() {
    let s = '';
    const vivas = new Set();
    for (const f of m.flechas) {
      const { p, q, c1, c2, mid } = trazo(f);
      const dq = norm(q.x - c2.x, q.y - c2.y), dp = norm(p.x - c1.x, p.y - c1.y);
      const ini = f.punta === 'ambas' ? { x: p.x - dp.x * 7, y: p.y - dp.y * 7 } : p;
      const fin = f.punta !== 'ninguna' ? { x: q.x - dq.x * 7, y: q.y - dq.y * 7 } : q;
      const d = `M${ini.x} ${ini.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${fin.x} ${fin.y}`;
      const full = `M${p.x} ${p.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${q.x} ${q.y}`;
      if (sel.has(f.id)) s += `<path d="${full}" fill="none" stroke="#1D4ED8" stroke-opacity=".28" stroke-width="6" stroke-linecap="round"/>`;
      s += `<path d="${d}" fill="none" stroke="${f.color}" stroke-width="${f.g}" stroke-linecap="round"${f.estilo === 'discontinua' ? ' stroke-dasharray="6 5"' : ''}/>`;
      if (f.punta !== 'ninguna') s += punta(q, dq, f.color);
      if (f.punta === 'ambas') s += punta(p, { x: -dp.x, y: -dp.y }, f.color);
      s += `<path class="es-hit" data-f="${f.id}" d="${full}" fill="none" stroke="transparent" stroke-width="12"/>`;
      if (f.texto || editando === f.id) {
        vivas.add(f.id);
        let e = etqs.get(f.id);
        if (!e) { e = document.createElement('div'); e.className = 'es-etq'; e.dataset.f = f.id; capa.append(e); etqs.set(f.id, e); }
        e.style.left = mid.x + 'px'; e.style.top = mid.y + 'px';
        if (editando !== f.id && e.textContent !== f.texto) e.textContent = f.texto;
      }
    }
    for (const [id, e] of etqs) if (!vivas.has(id)) { e.remove(); etqs.delete(id); }
    svg.innerHTML = s + (drag?.tmp || '');
  }

  // Si el texto no cabe en una forma de tamaño fijo, se reduce con zoom (también las palabras con tamaño propio), hasta la mitad.
  function encoger(d, tx, fijo) {
    tx.style.zoom = '';
    if (!fijo) return true;
    if (!d.offsetHeight) return false; // sin maquetar (oculta): medir aquí dejaba la letra al 50 %; se reintenta en el siguiente pintar
    const cs = getComputedStyle(d), k = d.getBoundingClientRect().height / d.offsetHeight || 1; // k: zoom del lienzo
    const hueco = (d.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) * k;
    for (let z = 1; tx.getBoundingClientRect().height > hueco + 0.5 && z > 0.5;) { z = Math.round((z - 0.05) * 100) / 100; tx.style.zoom = z; }
    return true;
  }

  function pintar() {
    const vivos = new Set(m.nodos.map(n => n.id));
    for (const [id, d] of cajas) if (!vivos.has(id)) { d.remove(); cajas.delete(id); alturas.delete(id); anchos.delete(id); }
    const mueve = drag?.tipo === 'mover' && drag.moved;
    for (const n of m.nodos) {
      let d = cajas.get(n.id);
      if (!d) {
        d = document.createElement('div'); d.dataset.id = n.id;
        d.innerHTML = '<div class="es-txt"></div><svg class="es-rombo" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="50,1 99,50 50,99 1,50"/></svg>' + ['t', 'b', 'l', 'r'].map(l => `<i class="es-asa" data-l="${l}"></i>`).join('') + ['nw', 'ne', 'sw', 'se'].map(c => `<i class="es-tir" data-c="${c}"></i>`).join('');
        capa.append(d); cajas.set(n.id, d);
      }
      d.className = `es-nodo forma-${n.forma}${sel.has(n.id) ? ' sel' : ''}${sel.size === 1 && sel.has(n.id) && !editando ? ' unica' : ''}${editando === n.id ? ' editando' : ''}${mueve && sel.has(n.id) ? ' arrastrando' : ''}${drag?.obj === n.id ? ' objetivo' : ''}`;
      const fondo = n.color === 'transparente' ? 'transparent' : n.color;
      const bc = n.borde === 'ninguno' || (!n.borde && (n.forma === 'nota' || n.forma === 'texto')) ? 'transparent' : n.borde || (n.color === 'transparente' ? '#B9B7AF' : `color-mix(in srgb, ${fondo}, #1C1B19 16%)`);
      d.querySelectorAll('.es-asa').forEach(a => a.classList.toggle('cerca', drag?.obj === n.id && drag.lado2 === a.dataset.l));
      const st = d.style, t = d.firstChild.style;
      st.left = n.x + 'px'; st.top = n.y + 'px'; st.width = n.forma === 'texto' && n.auto !== false ? 'max-content' : n.w + 'px'; st.setProperty('--w', n.w + 'px'); // el texto suelto mide lo que su línea más larga
      const fijo = n.auto === false && !!n.h && n.forma !== 'texto'; // tamaño fijo: no crece; la letra se reduce si no cabe
      st.height = fijo ? M.altoNodo(n) + 'px' : '';
      st.minHeight = fijo ? '' : (n.forma === 'elipse' || n.forma === 'rombo' || n.forma === 'circulo' ? M.altoNodo(n) : n.h || 0) + 'px';
      st.setProperty('--fondo', fondo); st.setProperty('--bc', bc); st.setProperty('--bw', n.ba + 'px');
      t.fontSize = n.fs + 'px'; t.fontWeight = n.b ? 600 : ''; t.fontStyle = n.i ? 'italic' : ''; t.textDecoration = n.u ? 'underline' : '';
      t.color = n.tc; t.textAlign = { izq: 'left', centro: 'center', der: 'right' }[n.al];
      const tx = d.firstChild, hh = n.html || null;
      if (editando !== n.id && (tx._html !== hh || (!hh && tx.textContent !== n.texto))) { if (hh) tx.innerHTML = hh; else tx.textContent = n.texto; tx._html = hh; }
      const clave = fijo ? [n.w, n.h, n.fs, n.b, n.forma, n.html || n.texto].join('|') : '';
      if (tx._ajuste !== clave && encoger(d, tx, fijo)) tx._ajuste = clave;
    }
    for (const n of m.nodos) { const d = cajas.get(n.id); alturas.set(n.id, d.offsetHeight); anchos.set(n.id, d.offsetWidth); }
    tamano();
    pintarFlechas();
    aplicarVista();
    emitir();
  }

  function aplicarVista() {
    capa.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`;
    capa.style.setProperty('--z', v.z);
    let paso = 24 * v.z; while (paso < 12) paso *= 4; // puntos del fondo: nunca más juntos de 12 px
    lienzo.style.backgroundSize = `${paso}px ${paso}px`; lienzo.style.backgroundPosition = `${v.x}px ${v.y}px`;
    pct.textContent = Math.round(v.z * 100) + ' %';
  }
  function zoomEn(cx, cy, nz) {
    nz = clamp(nz, Z_MIN, Z_MAX);
    const r = lienzo.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
    v.x = px - (px - v.x) * nz / v.z; v.y = py - (py - v.y) * nz / v.z; v.z = nz;
    aplicarVista();
  }
  const zoomC = nz => { const r = lienzo.getBoundingClientRect(); zoomEn(r.left + r.width / 2, r.top + r.height / 2, nz); }; // zoom sobre el centro de la vista
  const centroVista = () => { const r = lienzo.getBoundingClientRect(); return pt({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); };
  function ajustar(tope = 1.25) {
    if (!m.nodos.length) { Object.assign(v, { x: 0, y: 0, z: 1 }); return aplicarVista(); }
    const cs = m.nodos.map(caja);
    // las flechas curvas abultan fuera de las cajas: se suman puntos de su bezier (t = ¼, ½, ¾)
    const bz = (t, a, b, c, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
    for (const f of m.flechas) {
      if (!nodo(f.de) || !nodo(f.a)) continue;
      const { p, q, c1, c2 } = trazo(f);
      for (const t of [.25, .5, .75]) cs.push({ x: bz(t, p.x, c1.x, c2.x, q.x), y: bz(t, p.y, c1.y, c2.y, q.y), w: 0, h: 0 });
    }
    const x0 = Math.min(...cs.map(c => c.x)), y0 = Math.min(...cs.map(c => c.y)), x1 = Math.max(...cs.map(c => c.x + c.w)), y1 = Math.max(...cs.map(c => c.y + c.h));
    const lado = m.ajuste ? m.alto - 2 : 0; // pequeña: el tamaño final, no el de mitad de la transición
    const W = lado || lienzo.clientWidth || 800, H = (lado || lienzo.clientHeight || m.alto) - (alto.offsetHeight || 10), pad = 40; // sin el asa .es-alto, que tapa el borde de abajo
    v.z = clamp(Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0)), Z_MIN, tope);
    v.x = (W - (x1 - x0) * v.z) / 2 - x0 * v.z; v.y = (H - (y1 - y0) * v.z) / 2 - y0 * v.z;
    aplicarVista();
  }
  function revelar(id) {
    const n = nodo(id); if (!n) return;
    const c = caja(n), W = lienzo.clientWidth, H = lienzo.clientHeight;
    const a = c.x * v.z + v.x, b = (c.x + c.w) * v.z + v.x, t = c.y * v.z + v.y, u = (c.y + c.h) * v.z + v.y;
    const dx = a < 20 ? 20 - a : b > W - 20 ? W - 20 - b : 0, dy = t < 20 ? 20 - t : u > H - 20 ? H - 20 - u : 0;
    if (dx || dy) { v.x += dx; v.y += dy; aplicarVista(); }
  }

  // La barra de formato vive arriba, en app.js: aquí solo se avisa de la selección (evento esquema:seleccion).
  const NOMBRES = { nodos: ['fs', 'b', 'i', 'u', 'tc', 'color', 'borde', 'ba', 'al', 'forma', 'auto', 'h'], flechas: ['color', 'g', 'punta', 'estilo', 'tipo'] };
  function emitir(forzar) {
    const ns = selNodos().map(nodo).filter(Boolean), fl = [...sel].filter(i => !esN(i)).map(flecha).filter(Boolean);
    const tipo = ns.length ? 'nodos' : fl.length ? 'flechas' : null, l = tipo === 'nodos' ? ns : fl;
    // valores comunes de la selección; null si difieren (también es null el borde automático)
    const valores = tipo && Object.fromEntries(NOMBRES[tipo].map(k => [k, l.every(o => o[k] === l[0][k]) ? l[0][k] : null]));
    const firma = JSON.stringify([tipo, l.map(o => o.id), valores, !!editando]);
    if (!forzar && firma === ultimaFirma) return;
    ultimaFirma = firma;
    if (!tipo && dueno !== yo) return; // otro esquema es el que tiene la selección
    dueno = tipo ? yo : null;
    const ids = l.map(o => o.id);
    const aplicar = c => { M.estilar(m, ids, c); commit(); if (!editando) lienzo.focus({ preventScroll: true }); emitir(true); };
    document.dispatchEvent(new CustomEvent('esquema:seleccion', { detail: {
      tipo, n: l.length, valores, aplicar,
      editar: () => { editar(ids[0]); },
      editando: !!editando && esN(editando), formatoTexto: c => formato(c), tamTexto: px => tamTexto(px),
      ajustarAlTexto: () => aplicar({ auto: true, h: null }),
      borrar: () => { borrarSel(); lienzo.focus({ preventScroll: true }); },
      copiar: () => copiarSel(), cortar: () => cortarSel(), pegar: () => pegarEsq(true),
    } }));
  }

  // Acciones
  async function copiarSel() {
    const ns = selNodos(); if (!ns.length) return;
    copiado = M.copiar(m, ns); cascada = 0;
    try { await navigator.clipboard.writeText(PREFIJO + JSON.stringify(copiado)); } catch { /* basta la variable */ }
  }
  function cortarSel() { if (!selNodos().length) return; copiarSel(); borrarSel(); }
  async function pegarEsq(conRaton) {
    let datos = copiado;
    try { const t = await navigator.clipboard.readText(); if (t.startsWith(PREFIJO)) datos = JSON.parse(t.slice(PREFIJO.length)); } catch { /* sin permiso o JSON roto: la variable */ }
    if (!Array.isArray(datos?.nodos)) return;
    const d = M.normalizar(datos); if (!d.nodos.length) return;
    cascada++;
    let dx = 24 * cascada, dy = dx;
    if (raton && (conRaton || sobre)) {
      const cs = d.nodos.map(caja), x0 = Math.min(...cs.map(c => c.x)), y0 = Math.min(...cs.map(c => c.y));
      dx = raton.x - (x0 + (Math.max(...cs.map(c => c.x + c.w)) - x0) / 2) + 24 * (cascada - 1); dy = raton.y - (y0 + (Math.max(...cs.map(c => c.y + c.h)) - y0) / 2) + 24 * (cascada - 1);
    }
    const ids = M.pegar(m, d, Math.round(dx), Math.round(dy));
    sel = new Set(ids); commit(); if (ids[0]) revelar(ids[0]);
  }
  function borrarSel() { if (!sel.size) return; M.borrar(m, [...sel]); sel = new Set(); commit(); }
  function editar(id, nueva = false) { // nueva: la tarjeta se acaba de crear; solo esas se borran si se dejan vacías
    terminar(false);
    editando = id; editNueva = nueva; sel = new Set([id]);
    antes = esN(id) ? nodo(id).texto : flecha(id).texto; antesHtml = esN(id) ? nodo(id).html : '';
    pintar();
    const t = elEdit(id);
    t.contentEditable = esN(id) ? 'true' : 'plaintext-only'; // la tarjeta admite negrita por palabras; la etiqueta no
    if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true';
    t.focus();
    const r = document.createRange(); r.selectNodeContents(t);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  const leer = t => t.innerText.replace(/\n+$/, '');
  const leerHtml = t => M.limpiarHtml(t.innerHTML);
  // Tamaño de lo seleccionado dentro de la tarjeta que se edita (como la negrita por palabras). Sin selección: false y
  // app.js cambia el de toda la tarjeta. rangoTxt guarda la selección porque el campo de tamaño de la barra se lleva el foco.
  let rangoTxt = null;
  document.addEventListener('selectionchange', () => {
    const t = editando && esN(editando) && elEdit(editando), s = getSelection();
    if (!t || document.activeElement !== t || !s.rangeCount || !t.contains(s.anchorNode)) return; // al pasar al campo de tamaño no se pisa
    rangoTxt = s.getRangeAt(0).cloneRange();
    const n = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
    document.dispatchEvent(new CustomEvent('esquema:tamtexto', { detail: Math.round(parseFloat(getComputedStyle(n).fontSize)) }));
  });
  function tamTexto(px) {
    const t = editando && esN(editando) && elEdit(editando), s = getSelection();
    const r = t && (s.rangeCount && t.contains(s.anchorNode) ? s.getRangeAt(0) : rangoTxt);
    if (!r || r.collapsed || !t.contains(r.commonAncestorContainer)) return false;
    t.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(r);
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7'); // marca lo seleccionado con <font size=7>; se cambia por un span en px
    const nuevos = [...t.querySelectorAll('font[size="7"]')].map(f => {
      f.querySelectorAll('span').forEach(x => x.replaceWith(...x.childNodes)); // el tamaño nuevo manda sobre el de dentro
      const sp = document.createElement('span'); sp.style.fontSize = px + 'px'; sp.append(...f.childNodes); f.replaceWith(sp); return sp;
    });
    if (nuevos.length) { const nr = document.createRange(); nr.setStart(nuevos[0], 0); nr.setEnd(nuevos.at(-1), nuevos.at(-1).childNodes.length); s.removeAllRanges(); s.addRange(nr); } // dentro del span: el campo lee su tamaño
    t.dispatchEvent(new Event('input', { bubbles: true })); // guarda el html con los span
    return true;
  }
  // Formato de lo seleccionado dentro de la tarjeta que se edita (⌘B, ⌘I, ⌘U, ⇧⌘X o la barra de arriba).
  function formato(cmd) {
    if (!editando || !esN(editando)) return;
    document.execCommand('styleWithCSS', false, false); // <b> y no <span style>: es lo que guarda limpiarHtml
    document.execCommand(cmd);
  }
  function terminar(enfocar) {
    if (!editando) return;
    const id = editando, t = elEdit(id), txt = t ? leer(t) : antes;
    editando = null;
    const o = esN(id) ? nodo(id) : flecha(id);
    if (o) { o.texto = txt; if (esN(id)) { o.html = t ? leerHtml(t) : o.html; M.ajustarAncho(o); } }
    t?.removeAttribute('contenteditable');
    getSelection().removeAllRanges();
    // Como en Miro: una tarjeta nueva que se deja vacía y sin hijas desaparece.
    if (o && esN(id) && !txt.trim() && editNueva && !antes.trim() && !m.flechas.some(f => f.de === id)) {
      M.borrar(m, [id]); sel = new Set(); commit();
    } else if (txt !== antes || (o && esN(id) && o.html !== antesHtml)) commit(); else pintar();
    if (enfocar) lienzo.focus({ preventScroll: true });
  }
  capa.addEventListener('input', () => {
    if (!editando) return;
    const o = esN(editando) ? nodo(editando) : flecha(editando), t = elEdit(editando);
    if (!o || !t) return;
    o.texto = leer(t); if (esN(editando)) { o.html = leerHtml(t); M.ajustarAncho(o); }
    datos(); pintar(); // el evento input nativo sigue subiendo al editor y dispara el autoguardado
  });
  capa.addEventListener('paste', e => {
    if (!editando) return;
    e.preventDefault(); e.stopPropagation();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'));
  });
  capa.addEventListener('focusout', e => { if (editando && e.target === elEdit(editando) && !e.relatedTarget?.closest?.('#barra')) terminar(false); }); // la barra de arriba (p. ej. el campo de tamaño) no corta la edición

  // Puntero
  lienzo.addEventListener('pointerdown', e => {
    if (drag || e.button !== 0) return; // segundo puntero: se ignora
    const t = e.target;
    if (editando && elEdit(editando)?.contains(t)) return;
    if (editando) terminar(false);
    e.preventDefault();
    lienzo.focus({ preventScroll: true });
    const p = pt(e), asa = t.closest('.es-asa'), tir = t.closest('.es-tir')?.dataset.c, nd = t.closest('.es-nodo'), fl = t.closest('[data-f]')?.dataset.f;
    const clave = asa || tir ? null : nd ? nd.dataset.id : fl || 'vacio';
    const doble = clave && ultimo && ultimo.clave === clave && e.timeStamp - ultimo.t < 350 && Math.hypot(e.clientX - ultimo.x, e.clientY - ultimo.y) < 6;
    ultimo = doble || !clave ? null : { clave, t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (doble) {
      if (clave === 'vacio') { const n = M.nuevoNodo(m, p.x - 40, p.y - 18); sel = new Set([n.id]); commit(); editar(n.id, true); } else editar(clave);
      return;
    }
    lienzo.setPointerCapture(e.pointerId);
    const base = { pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
    if (tir) {
      const id = nd.dataset.id, c = caja(nodo(id)); sel = new Set([id]);
      drag = { ...base, tipo: 'redim', id, c: tir, p0: p, r0: c }; lienzo.classList.add(tir === 'nw' || tir === 'se' ? 'rd-nwse' : 'rd-nesw');
    } else if (asa) { const id = nd.dataset.id; sel = new Set([id]); drag = { ...base, tipo: 'conectar', de: id, lado: asa.dataset.l }; }
    else if (nd || fl) {
      const id = nd ? nd.dataset.id : fl;
      if (e.shiftKey && sel.has(id)) { sel.delete(id); drag = { ...base, tipo: 'nada' }; }
      else {
        if (e.shiftKey) sel.add(id); else if (!sel.has(id)) sel = new Set([id]);
        drag = nd ? { ...base, tipo: 'mover', id, p0: p, ap: { x: 0, y: 0 }, shift: e.shiftKey } : { ...base, tipo: 'nada' };
      }
    } else if (e.shiftKey || el.classList.contains('es-completo')) { // en pantalla completa arrastrar selecciona; se mueve con el trackpad
      if (!e.shiftKey) sel = new Set();
      drag = { ...base, tipo: 'rect', p0: p, previo: new Set(sel) };
    }
    else { sel = new Set(); drag = { ...base, tipo: 'pan', vx: v.x, vy: v.y }; lienzo.classList.add('panning'); }
    pintar();
  });
  lienzo.addEventListener('pointermove', e => { raton = pt(e); sobre = true; });
  lienzo.addEventListener('pointerleave', () => { sobre = false; });
  // El menú del botón derecho (app.js) pregunta cuántos nodos hay seleccionados (detail.n) y pide copiar/cortar/pegar.
  el.addEventListener('esquema:cmd', e => {
    e.detail.n = selNodos().length;
    const aj = { grande: null, izq: 'izq', der: 'der' }[e.detail.que];
    if (aj !== undefined) { // cambia el tamaño de la pizarra; al pasar a pequeña arranca en 280 si venía grande
      if (m.ajuste !== aj) { if (aj && !m.ajuste) m.alto = 280; else if (!aj && m.ajuste) m.alto = 440; m.ajuste = aj; commit(); }
      return;
    }
    const f = { copiar: copiarSel, cortar: cortarSel, pegar: () => pegarEsq(true) }[e.detail.que];
    if (f) { f(); lienzo.focus({ preventScroll: true }); } // tras el menú, ⌘X, Supr… vuelven a ir a la pizarra
  });
  lienzo.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return;
    drag.moved = true;
    const p = pt(e);
    if (drag.tipo === 'pan') { v.x = drag.vx + e.clientX - drag.sx; v.y = drag.vy + e.clientY - drag.sy; aplicarVista(); }
    else if (drag.tipo === 'mover') {
      const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
      M.mover(m, selNodos(), dx - drag.ap.x, dy - drag.ap.y); drag.ap = { x: dx, y: dy }; pintar();
    } else if (drag.tipo === 'redim') {
      const { r0, c } = drag;
      let w = r0.w + (c.includes('e') ? p.x - drag.p0.x : drag.p0.x - p.x), h = r0.h + (c.includes('s') ? p.y - drag.p0.y : drag.p0.y - p.y);
      if (e.shiftKey) { const k = Math.max(w / r0.w, h / r0.h); w = r0.w * k; h = r0.h * k; }
      const n = M.redimensionar(m, drag.id, w, h); // la esquina contraria queda fija
      n.x = c.includes('w') ? r0.x + r0.w - n.w : r0.x; n.y = c.includes('n') ? r0.y + r0.h - n.h : r0.y;
      pintar();
    } else if (drag.tipo === 'rect') {
      const r = lienzo.getBoundingClientRect(), a = { x: Math.min(drag.sx, e.clientX) - r.left, y: Math.min(drag.sy, e.clientY) - r.top };
      Object.assign(marco.style, { display: 'block', left: a.x + 'px', top: a.y + 'px', width: Math.abs(e.clientX - drag.sx) + 'px', height: Math.abs(e.clientY - drag.sy) + 'px' });
      const x0 = Math.min(drag.p0.x, p.x), x1 = Math.max(drag.p0.x, p.x), y0 = Math.min(drag.p0.y, p.y), y1 = Math.max(drag.p0.y, p.y);
      sel = new Set(drag.previo);
      m.nodos.forEach(n => { const c = caja(n); if (c.x < x1 && c.x + c.w > x0 && c.y < y1 && c.y + c.h > y0) sel.add(n.id); });
      pintar();
    } else if (drag.tipo === 'conectar') {
      const o = nodo(drag.de), b = M.puntoLado(caja(o), drag.lado) || M.puntoBorde(caja(o), p.x, p.y);
      const sobre = document.elementFromPoint(e.clientX, e.clientY)?.closest('.es-nodo');
      drag.obj = sobre && cajas.get(sobre.dataset.id) === sobre && sobre.dataset.id !== drag.de ? sobre.dataset.id : null;
      drag.lado2 = drag.obj ? M.ladoMasCercano(caja(nodo(drag.obj)), p.x, p.y) : null; // imán: la línea acaba pegada al punto más cercano
      const q = drag.obj ? M.puntoLado(caja(nodo(drag.obj)), drag.lado2) : p;
      drag.tmp = `<path d="M${b.x} ${b.y}L${q.x} ${q.y}" fill="none" stroke="#1D4ED8" stroke-width="1.75" stroke-dasharray="5 4" stroke-linecap="round"/>`;
      pintar();
    }
  });
  const fin = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag; drag = null;
    marco.style.display = 'none'; lienzo.classList.remove('panning', 'rd-nwse', 'rd-nesw');
    if (d.tipo === 'mover') {
      if (d.moved) { m.nodos.forEach(n => { if (sel.has(n.id)) { n.x = Math.round(n.x); n.y = Math.round(n.y); } }); commit(); }
      else { if (!d.shift && sel.size > 1) sel = new Set([d.id]); pintar(); }
    } else if (d.tipo === 'redim') { if (d.moved) commit(); else pintar(); // un solo paso de deshacer
    } else if (d.tipo === 'conectar' && d.moved && e.type === 'pointerup') {
      let id = d.obj, nuevo = false;
      if (!id) {
        const sobre = document.elementFromPoint(e.clientX, e.clientY)?.closest('.es-nodo');
        if (!sobre || !el.contains(sobre)) { const p = pt(e), n = M.nuevoNodo(m, p.x - 40, p.y - 18); id = n.id; nuevo = true; }
      }
      const fp = pt(e), hasta = !nuevo && id ? (d.obj === id && d.lado2) || M.ladoMasCercano(caja(nodo(id)), fp.x, fp.y) : undefined; // llega al punto resaltado
      const f = id && M.conectar(m, d.de, id, 'fin', d.lado, hasta);
      if (f) sel = new Set([nuevo ? id : f.id]);
      if (f) commit(); else pintar();
      if (nuevo) editar(id, true);
    } else pintar();
  };
  lienzo.addEventListener('pointerup', fin);
  lienzo.addEventListener('pointercancel', fin);

  lienzo.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) { // en la nota, la rueda desplaza la página; en pantalla completa, el lienzo
      if (!el.classList.contains('es-completo')) return;
      e.preventDefault(); v.x -= e.deltaX; v.y -= e.deltaY; return aplicarVista();
    }
    e.preventDefault(); zoomEn(e.clientX, e.clientY, v.z * Math.exp(-clamp(e.deltaY * (e.ctrlKey ? 0.01 : 0.003), -0.15, 0.15))); // tope por evento: una muesca de rueda (deltaY ≥ 100) saltaba del 125 % al 400 %
  }, { passive: false });
  let z0 = 1; // pellizco en Safari
  lienzo.addEventListener('gesturestart', e => { e.preventDefault(); z0 = v.z; });
  lienzo.addEventListener('gesturechange', e => { e.preventDefault(); zoomEn(e.clientX, e.clientY, z0 * e.scale); });
  el.addEventListener('dragstart', e => e.preventDefault());

  $('.es-zoom').addEventListener('click', e => {
    const z = e.target.closest('button')?.dataset.z; if (!z) return;
    if (z === 'c') completo(!el.classList.contains('es-completo'));
    else if (z === 'a') ajustar(); else zoomC(z === '-' ? v.z / 1.2 : z === '+' ? v.z * 1.2 : 1);
  });

  $('.es-formas').addEventListener('click', e => {
    const f = e.target.closest('button')?.dataset.forma; if (f) crearForma(f, centroVista());
  });
  // Crea una forma centrada en p (coordenadas de la pizarra) y entra a editarla: la usan la barra de formas y las teclas T, R, O, N.
  function crearForma(f, p) {
    let x = p.x - 40, y = p.y - 18;
    while (m.nodos.some(n => Math.abs(n.x - x) < 4 && Math.abs(n.y - y) < 4)) { x += 24; y += 24; } // no apilar una encima de otra
    const n = M.nuevoNodo(m, x, y); n.forma = f; if (f === 'nota') n.color = '#FFF3B0'; M.tamFijo(n);
    sel = new Set([n.id]); commit(); editar(n.id, true);
  }

  // Pantalla completa: el mismo esquema ocupa la ventana; el centro de la vista no se mueve.
  function completo(si) {
    const W = lienzo.clientWidth, H = lienzo.clientHeight;
    const barra = document.querySelector('#barra');
    const colocar = () => { const r = si && barra?.getBoundingClientRect(); Object.assign(el.style, { top: r ? r.bottom + 'px' : '', left: r ? r.left + 'px' : '' }); }; // bajo la barra de formato
    colocar();
    yo.obsBarra?.disconnect(); yo.obsBarra = si && barra ? new ResizeObserver(colocar) : null; // la barra cambia de alto al seleccionar: que no tape la pizarra
    yo.obsBarra?.observe(barra);
    el.classList.toggle('es-completo', si);
    $('.es-completo-btn').setAttribute('aria-label', si ? 'Salir de pantalla completa' : 'Pantalla completa');
    v.x += (lienzo.clientWidth - W) / 2; v.y += (lienzo.clientHeight - H) / 2; aplicarVista();
    lienzo.focus({ preventScroll: true });
  }

  // Alto ajustable
  alto.addEventListener('pointerdown', e => {
    if (drag) return;
    e.preventDefault(); alto.setPointerCapture(e.pointerId);
    drag = { tipo: 'nada', pid: e.pointerId, y0: e.clientY, a0: m.alto, alto: true };
  });
  alto.addEventListener('pointermove', e => {
    if (!drag?.alto || e.pointerId !== drag.pid) return;
    m.alto = Math.min(m.ajuste ? M.ALTO_MAX_PEQ : Infinity, Math.max(M.ALTO_MIN, Math.round(drag.a0 + e.clientY - drag.y0))); tamano();
  });
  const finAlto = e => { if (!drag?.alto || e.pointerId !== drag.pid) return; const c = m.alto !== drag.a0; drag = null; if (c) commit(); };
  alto.addEventListener('pointerup', finAlto);
  alto.addEventListener('pointercancel', finAlto);

  // Teclado
  el.addEventListener('keydown', e => {
    if (editando) {
      const c = (e.metaKey || e.ctrlKey) && !e.altKey, K = e.key.toLowerCase();
      const f = !c ? null : e.shiftKey ? (K === 'x' ? 'strikeThrough' : null) : { b: 'bold', i: 'italic', u: 'underline' }[K];
      if (c && !e.shiftKey && K === 'a') { // explícito: en Chrome, ⌘A dentro de una tarjeta (contenteditable en un bloque no editable) dejaba la selección vacía
        e.preventDefault(); const r = document.createRange(); r.selectNodeContents(elEdit(editando)); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      } else if (f) { e.preventDefault(); formato(f); }
      else if (e.key === 'Enter' && esN(editando) && !e.isComposing) { e.preventDefault(); document.execCommand('insertLineBreak'); } // en tarjetas Intro salta de línea; se sale con Esc o clic fuera
      else if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && !e.isComposing)) { e.preventDefault(); terminar(true); }
      e.stopPropagation(); return;
    }
    if (e.target !== lienzo) return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key, ns = selNodos(), K = k.toLowerCase(), c = e.code;
    const flechaSel = [...sel].filter(i => !esN(i));
    let hecho = true;
    if (cmd && K === 'd') { if (ns.length) { sel = new Set(M.duplicar(m, ns)); commit(); } }
    else if (cmd && !e.shiftKey && K === 'c') copiarSel();
    else if (cmd && !e.shiftKey && K === 'x') cortarSel();
    else if (cmd && !e.shiftKey && K === 'v') pegarEsq(false);
    else if (cmd && K === 'a') { sel = new Set(m.nodos.map(n => n.id)); pintar(); }
    else if (cmd && !e.shiftKey && !e.altKey && ['b', 'i', 'u'].includes(K) && ns.length) { M.estilar(m, ns, { [K]: !ns.every(id => nodo(id)[K]) }); commit(); }
    else if (cmd && !e.altKey && (k === '+' || k === '=' || k === '-')) zoomC(k === '-' ? v.z / 1.2 : v.z * 1.2); // con preventDefault (abajo): que no haga zoom la página
    else if (cmd || e.altKey) hecho = false;
    else if (e.shiftKey && c === 'Digit1') ajustar();
    else if (e.shiftKey && c === 'Digit0') zoomC(1);
    else if (!e.shiftKey && FORMA_TECLA[K]) { if (!e.repeat && !e.isComposing) crearForma(FORMA_TECLA[K], sobre && raton ? raton : centroVista()); }
    else if (k === 'Tab' && ns.length === 1) { const n = M.hijo(m, ns[0]); sel = new Set([n.id]); commit(); revelar(n.id); editar(n.id, true); }
    else if (k === 'Enter' && e.shiftKey && ns.length === 1) { const n = M.hermano(m, ns[0]); sel = new Set([n.id]); commit(); revelar(n.id); editar(n.id, true); }
    else if ((k === 'Enter' || k === 'F2') && !e.shiftKey && (ns.length === 1 || (!ns.length && flechaSel.length === 1))) editar(ns[0] || flechaSel[0]);
    else if (k === 'Delete' || k === 'Backspace') borrarSel();
    else if (k.startsWith('Arrow') && ns.length) {
      const pp = e.shiftKey ? 1 : 10, [dx, dy] = { ArrowLeft: [-pp, 0], ArrowRight: [pp, 0], ArrowUp: [0, -pp], ArrowDown: [0, pp] }[k];
      M.mover(m, ns, dx, dy);
      commit(); // las pulsaciones seguidas caen en un solo paso de deshacer (el historial de la nota agrupa los cambios seguidos)
    } else if (k === 'Escape' && el.classList.contains('es-completo') && !sel.size) completo(false);
    else if (k === 'Escape') { sel = new Set(); pintar(); }
    else hecho = false;
    if (hecho) { e.preventDefault(); e.stopPropagation(); }
  });

  instancias.add({ el, limpiar() { terminar(false); if (sel.size) { sel = new Set(); pintar(); } } });
  montados.set(el, {
    enfocar() { sel = new Set([m.nodos[0]?.id].filter(Boolean)); pintar(); lienzo.focus(); },
    cargar(d) { terminar(false); m = M.normalizar(d); el.setAttribute('data-esquema', d); sel = new Set([...sel].filter(i => nodo(i) || flecha(i))); pintar(); }, // deshacer de la nota: sin desmontar (conserva zoom y pantalla completa)
  });
  pintar(); ajustar(1);
}

// Un clic fuera de un bloque quita su selección.
document.addEventListener('pointerdown', e => {
  if (e.target.closest?.('#barra, .flota')) return; // la barra de arriba formatea el esquema: no pierde la selección
  // composedPath: el lienzo repinta en su pointerdown y e.target (p. ej. una flecha) puede haber salido ya del DOM
  const ruta = e.composedPath();
  for (const i of instancias) { if (!i.el.isConnected) instancias.delete(i); else if (!ruta.includes(i.el)) i.limpiar(); }
});

export function montarEsquemas(editor) {
  dueno = null;
  document.dispatchEvent(new CustomEvent('esquema:seleccion', { detail: { tipo: null, n: 0, valores: null } })); // nota nueva: barra normal
  editor.querySelectorAll('div.esquema[data-esquema]').forEach(montarUno); }

// opciones: { ajuste: 'izq'|'der', antesDe: bloque } → pizarra pequeña cuadrada (alto 280) justo antes de ese bloque (o del bloque del cursor).
// Deshacer de la nota: pone otros datos en una pizarra ya montada. false si no lo está.
export function cargarEsquema(el, d) { const x = montados.get(el); if (x) x.cargar(d); return !!x; }

export function insertarEsquema(editor, { ajuste = null, antesDe = null } = {}) {
  const el = document.createElement('div');
  el.className = 'esquema';
  el.setAttribute('contenteditable', 'false');
  el.setAttribute('data-esquema', JSON.stringify(Object.assign(M.crear(), ajuste === 'izq' || ajuste === 'der' ? { ajuste, alto: 280 } : {})));
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null;
  if (r && editor.contains(r.startContainer)) {
    let b = r.startContainer;
    while (b !== editor && b.parentNode !== editor) b = b.parentNode; // con la nota vacía el cursor está en el propio editor
    if (antesDe?.parentNode === editor) antesDe.before(el);
    else if (b === editor || b.nodeType === 3) r.insertNode(el); else if (ajuste) b.before(el); else b.after(el);
  } else if (antesDe?.parentNode === editor) antesDe.before(el); else editor.append(el);
  if (!el.nextSibling) { const p = document.createElement('p'); p.innerHTML = '<br>'; el.after(p); }
  montarUno(el);
  montados.get(el).enfocar();
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function htmlParaGuardar(editor) {
  const c = editor.cloneNode(true);
  c.querySelectorAll('div.esquema[data-esquema]').forEach(d => {
    const n = document.createElement('div');
    n.className = 'esquema'; n.setAttribute('contenteditable', 'false'); n.setAttribute('data-esquema', d.getAttribute('data-esquema'));
    d.replaceWith(n);
  });
  return c.innerHTML;
}
