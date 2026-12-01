// Lógica pura del esquema (sin DOM). Modelo: {v:1, alto, nodos:[{id,x,y,w,h,auto,texto,color,forma,fs,b,i,u,tc,borde,ba,al}], flechas:[{id,de,a,punta,estilo,color,g,texto}]}
// html: el mismo texto con formato por palabras (solo b, i, u, s y br; '' si no lleva); texto es su versión plana.
// h:null = alto ajustado al texto; auto:true = ancho ajustado al texto; borde:null = automático (más oscuro que el relleno).
export const COLORES = [
  ['Amarillo', '#FFF3B0'], ['Naranja', '#FFE0C2'], ['Rojo', '#FFD1CF'], ['Rosa', '#FFD6E8'], ['Violeta', '#E6DCFB'],
  ['Azul', '#D3E4FD'], ['Cian', '#CDF1F4'], ['Verde', '#D5F0D9'], ['Gris', '#E6E5E0'], ['Blanco', '#FFFFFF'],
];
export const COLORES_LINEA = [
  ['Gris', '#5E5C57'], ['Azul', '#1D4ED8'], ['Rojo', '#B42318'], ['Verde', '#15803D'], ['Naranja', '#C2410C'], ['Violeta', '#6D28D9'],
];
export const FORMAS = ['rect', 'pildora', 'nota', 'elipse', 'rombo', 'circulo', 'texto'];
export const ALINEACIONES = ['izq', 'centro', 'der'];
export const LIM = { w: [60, 1200], h: [32, 900], fs: [10, 200], ba: [1, 4], g: [1, 6] };
export const PUNTAS = ['fin', 'ambas', 'ninguna'];
export const ESTILOS = ['continua', 'discontinua'];
export const TIPOS_FLECHA = ['curva', 'recta'];
export const LADOS = ['t', 'b', 'l', 'r']; // puntos de enganche de una flecha: arriba, abajo, izquierda, derecha
// Tamaño fijo con el que nace cada forma: no crece con el texto (parte línea y, si no cabe, la letra se reduce al pintar).
export const TAM_FORMA = { rect: [160, 64], pildora: [160, 56], nota: [150, 150], elipse: [170, 96], rombo: [160, 112], circulo: [100, 100] };
export const W_MIN = 80, W_MAX = 260, ALTO_MIN = 240, ALTO_MAX_PEQ = 480, HUECO = 16;
const HEX = /^#[0-9a-f]{3,8}$/i, HEX6 = /^#[0-9a-f]{6}$/i, TINTA = '#1C1B19';
// Lo que se escribe en el campo de color → '#rrggbb' (admite sin # y la forma corta #abc); null si no es un color.
export function hexDe(v) {
  let h = String(v).trim().replace(/^#?/, '#');
  if (/^#[0-9a-f]{3}$/i.test(h)) h = '#' + [...h.slice(1)].map((c) => c + c).join('');
  return HEX6.test(h) ? h.toLowerCase() : null;
}
const esNum = v => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v));
// Número limitado a [a,b]; si no es un número, el valor por defecto d.
const lim = (v, [a, b], d, entero = true) => (esNum(v) ? Math.min(b, Math.max(a, entero ? Math.round(+v) : +v)) : d);

const sigId = (m, p) => p + (1 + Math.max(0, ...[...m.nodos, ...m.flechas].filter(o => o.id[0] === p).map(o => +o.id.slice(1) || 0)));

export function crear() {
  const m = { v: 1, alto: 440, ajuste: null, nodos: [], flechas: [] };
  const n = nuevoNodo(m, 0, 0, 'Idea principal');
  n.color = '#D3E4FD';
  return m;
}

// Lee un JSON (o texto) y lo deja válido; si no se puede, devuelve un esquema nuevo.
export function normalizar(entrada) {
  let o = entrada;
  try { if (typeof o === 'string') o = JSON.parse(o); } catch { return crear(); }
  if (!o || !Array.isArray(o.nodos)) return crear();
  const col = (c, d) => (typeof c === 'string' && HEX.test(c) ? c : d);
  const nodos = o.nodos.filter(n => n && typeof n.id === 'string').map(n => ({
    id: n.id, x: +n.x || 0, y: +n.y || 0, w: lim(n.w, LIM.w, W_MIN), h: n.h == null ? null : lim(n.h, LIM.h, null), auto: n.auto !== false,
    texto: String(n.texto ?? ''), html: limpiarHtml(n.html), color: n.color === 'transparente' ? n.color : col(n.color, '#FFFFFF'), forma: FORMAS.includes(n.forma) ? n.forma : 'rect',
    fs: lim(n.fs, LIM.fs, 14), b: !!n.b, i: !!n.i, u: !!n.u, tc: col(n.tc, TINTA), borde: n.borde === 'ninguno' ? n.borde : col(n.borde, null),
    ba: lim(n.ba, LIM.ba, 1), al: ALINEACIONES.includes(n.al) ? n.al : 'izq',
  }));
  const ids = new Set(nodos.map(n => n.id));
  const flechas = (Array.isArray(o.flechas) ? o.flechas : []).filter(f => f && typeof f.id === 'string' && ids.has(f.de) && ids.has(f.a) && f.de !== f.a).map(f => ({
    id: f.id, de: f.de, a: f.a, punta: PUNTAS.includes(f.punta) ? f.punta : 'fin', estilo: ESTILOS.includes(f.estilo) ? f.estilo : 'continua', tipo: TIPOS_FLECHA.includes(f.tipo) ? f.tipo : 'curva', desde: LADOS.includes(f.desde) ? f.desde : undefined, hasta: LADOS.includes(f.hasta) ? f.hasta : undefined,
    color: col(f.color, COLORES_LINEA[0][1]), g: lim(f.g, LIM.g, 1.75, false), texto: String(f.texto ?? ''),
  }));
  const ajuste = o.ajuste === 'izq' || o.ajuste === 'der' ? o.ajuste : null; // null = pizarra grande; izq/der = cuadrada y flotante
  return { v: 1, alto: Math.min(ajuste ? ALTO_MAX_PEQ : Infinity, Math.max(ALTO_MIN, +o.alto || 440)), ajuste, nodos, flechas };
}

// Deja solo <b>, <i>, <u>, <s> y <br> sin atributos (strong/em/strike cuentan igual) y <span> con un tamaño en px dentro
// de LIM.fs (tamaño por palabras); el resto de etiquetas se quita y un «<» o «>» suelto se escapa.
// Sin etiquetas de formato devuelve '' (la tarjeta es texto plano).
const TAG = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', s: 's', strike: 's', del: 's', br: 'br' };
export function limpiarHtml(h) {
  if (typeof h !== 'string') return '';
  const spans = []; // por cada <span> abierto, si se conservó: así su cierre se conserva o se quita igual
  const out = h.split(/(<\/?[a-z][a-z0-9]*\b[^>]*>)/i).map((p, k) => {
    if (k % 2 === 0) return p.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const [, cierre, nom] = /^<(\/?)([a-z0-9]+)/i.exec(p), t = TAG[nom.toLowerCase()];
    if (nom.toLowerCase() === 'span') {
      if (cierre) return spans.pop() ? '</span>' : '';
      const px = Math.round(+(/font-size:\s*(\d+(?:\.\d+)?)px/i.exec(p)?.[1]));
      const ok = px >= LIM.fs[0] && px <= LIM.fs[1]; spans.push(ok);
      return ok ? `<span style="font-size:${px}px">` : '';
    }
    return !t || (t === 'br' && cierre) ? '' : `<${cierre}${t}>`;
  }).join('').replace(/<br>$/, ''); // el <br> final que deja el navegador no es una línea
  return /<(?:[bius]>|span )/.test(out) ? out : '';
}

// [fracción del ancho útil, factor de alto] según la forma: en la elipse y el rombo el texto cabe en menos espacio.
const KF = { elipse: [0.72, 1.42], rombo: [0.5, 2], circulo: [0.7, 1] };
const cw = (fs = 14, b = false) => 7.4 * fs / 14 * (b ? 1.06 : 1);
// El tope de ancho crece con la letra para que una palabra grande no se salga.
export const anchoPara = (texto, fs = 14, b = false, forma = 'rect') => Math.min(Math.min(LIM.w[1], Math.max(W_MAX, fs * 12)), Math.max(W_MIN, Math.round(Math.max(0, ...String(texto).split('\n').map(l => l.length)) * cw(fs, b) / (KF[forma]?.[0] ?? 1) + 28)));
export function ajustarAncho(n) { // con palabras más grandes (span en px) se calcula con la mayor, para que no se partan
  const fs = Math.max(n.fs || 14, ...[...String(n.html || '').matchAll(/font-size:(\d+)px/g)].map((x) => +x[1]));
  if (n.auto !== false) n.w = anchoPara(n.texto, fs, n.b, n.forma); return n;
}
// Alto estimado (el DOM mide el real; aquí basta para colocar sin solapar). Si h es fijo y el texto no cabe, crece.
export function altoNodo(n) {
  if (n.forma === 'circulo') return n.w; // círculo de inicio/fin de BPMN: siempre tan alto como ancho
  if (n.auto === false && n.h) return n.h; // tamaño fijo: el texto se adapta a la forma, no al revés
  const fs = n.fs || 14, [f, kh] = KF[n.forma] || [1, 1];
  const cols = Math.max(1, (f === 1 ? n.w - 26 : n.w * f) / cw(fs, n.b));
  const txt = String(n.texto).split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / cols)), 0) * fs * 1.35;
  return Math.max(n.h || 0, Math.round(kh === 1 ? txt + 22 : txt * kh + 16));
}

const VN = {
  fs: v => lim(v, LIM.fs, undefined), b: v => (typeof v === 'boolean' ? v : undefined), i: v => (typeof v === 'boolean' ? v : undefined),
  u: v => (typeof v === 'boolean' ? v : undefined), tc: v => (typeof v === 'string' && HEX6.test(v) ? v : undefined),
  color: v => (v === 'transparente' || (typeof v === 'string' && HEX6.test(v)) ? v : undefined),
  borde: v => (v === null || v === 'ninguno' || (typeof v === 'string' && HEX6.test(v)) ? v : undefined), ba: v => lim(v, LIM.ba, undefined),
  al: v => (ALINEACIONES.includes(v) ? v : undefined), forma: v => (FORMAS.includes(v) ? v : undefined), auto: v => (typeof v === 'boolean' ? v : undefined),
  h: v => (v === null ? null : lim(v, LIM.h, undefined)),
};
const VF = {
  color: VN.tc, g: v => lim(v, LIM.g, undefined, false), punta: v => (PUNTAS.includes(v) ? v : undefined), estilo: v => (ESTILOS.includes(v) ? v : undefined), tipo: v => (TIPOS_FLECHA.includes(v) ? v : undefined),
};
// Aplica propiedades de estilo a nodos o flechas (según el id); descarta las no válidas y limita las numéricas.
export function estilar(m, ids, cambios) {
  const s = new Set(ids);
  for (const o of [...m.nodos, ...m.flechas]) {
    if (!s.has(o.id)) continue;
    const nodo = o.id[0] === 'n', fs0 = o.fs, forma0 = o.forma;
    for (const [k, f] of Object.entries(nodo ? VN : VF)) {
      const x = k in cambios ? f(cambios[k]) : undefined;
      if (x !== undefined) o[k] = x;
    }
    if (nodo && 'forma' in cambios && o.forma !== forma0) tamFijo(o); // al cambiar de forma, su tamaño por defecto
    if (nodo && o.auto === false && o.h && o.fs !== fs0) { const k = o.fs / fs0; o.w = lim(o.w * k, LIM.w, o.w); o.h = lim(o.h * k, LIM.h, o.h); } // forma de tamaño fijo: crece con su letra, si no la letra grande no cabe
    if (nodo) ajustarAncho(o);
  }
  return m;
}
// Pone el tamaño por defecto de su forma; el texto suelto sigue midiendo lo que su texto.
export function tamFijo(n) {
  const t = TAM_FORMA[n.forma];
  if (t) { [n.w, n.h] = t; n.auto = false; } else { n.h = null; n.auto = true; ajustarAncho(n); }
  return n;
}
// Redimensiona una tarjeta a mano: aplica los límites y deja de ajustar el ancho al texto.
export function redimensionar(m, id, w, h) {
  const n = m.nodos.find(n => n.id === id);
  if (!n) return null;
  n.w = lim(w, LIM.w, n.w); n.h = lim(h, LIM.h, n.h); n.auto = false;
  return n;
}

export function nuevoNodo(m, x, y, texto = '') {
  const n = { id: sigId(m, 'n'), x: Math.round(x), y: Math.round(y), w: anchoPara(texto), h: null, auto: true, texto, html: '', color: '#FFFFFF', forma: 'rect', fs: 14, b: false, i: false, u: false, tc: TINTA, borde: null, ba: 1, al: 'centro' };
  tamFijo(n);
  m.nodos.push(n);
  return n;
}

const rect = n => ({ x: n.x, y: n.y, w: n.w, h: n.texto === undefined ? n.h : altoNodo(n) }); // sin texto = ya es una caja medida
const choca = (a, b, g = 8) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
function sinChocar(m, n, ignorar = []) {
  const r = rect(n);
  for (let i = 0; i < 200; i++) {
    const o = m.nodos.find(o => o !== n && !ignorar.includes(o.id) && choca(r, rect(o)));
    if (!o) break;
    r.y = o.y + rect(o).h + HUECO;
  }
  n.y = Math.round(r.y);
}
export const padre = (m, id) => m.flechas.find(f => f.a === id && f.punta === 'ninguna')?.de ?? null;
const hijos = (m, id) => m.flechas.filter(f => f.de === id && f.punta === 'ninguna').map(f => m.nodos.find(n => n.id === f.a)).filter(Boolean);

const heredar = (n, p) => { ['color', 'forma', 'fs', 'b', 'i', 'u', 'tc', 'borde', 'ba', 'al', 'w', 'h', 'auto'].forEach(k => { n[k] = p[k]; }); ajustarAncho(n); };

export function hijo(m, idPadre) {
  const p = m.nodos.find(n => n.id === idPadre);
  if (!p) return null;
  const hs = hijos(m, idPadre);
  const n = nuevoNodo(m, p.x + p.w + 60, hs.length ? Math.max(...hs.map(h => h.y + rect(h).h)) + HUECO : p.y);
  heredar(n, p);
  sinChocar(m, n);
  conectar(m, idPadre, n.id, 'ninguna');
  return n;
}

export function hermano(m, id) {
  const o = m.nodos.find(n => n.id === id);
  if (!o) return null;
  const pa = padre(m, id);
  const n = nuevoNodo(m, o.x, o.y + rect(o).h + HUECO);
  heredar(n, o);
  sinChocar(m, n);
  if (pa) conectar(m, pa, n.id, 'ninguna');
  return n;
}

export function conectar(m, de, a, punta = 'fin', desde, hasta) {
  if (de === a || !m.nodos.some(n => n.id === de) || !m.nodos.some(n => n.id === a)) return null;
  if (m.flechas.some(f => f.de === de && f.a === a)) return null;
  const f = { id: sigId(m, 'f'), de, a, punta, estilo: 'continua', tipo: 'curva', color: COLORES_LINEA[0][1], g: 1.75, texto: '' };
  if (LADOS.includes(desde)) f.desde = desde; if (LADOS.includes(hasta)) f.hasta = hasta; // enganche elegido al arrastrar
  m.flechas.push(f);
  return f;
}

// ids: nodos y/o flechas. Borrar un nodo borra sus flechas.
export function borrar(m, ids) {
  const s = new Set(ids);
  m.nodos = m.nodos.filter(n => !s.has(n.id));
  m.flechas = m.flechas.filter(f => !s.has(f.id) && !s.has(f.de) && !s.has(f.a));
  return m;
}

export function mover(m, ids, dx, dy) {
  const s = new Set(ids);
  m.nodos.forEach(n => { if (s.has(n.id)) { n.x += dx; n.y += dy; } });
  return m;
}

// Copia nodos (y las flechas entre ellos) desplazados; devuelve los ids nuevos.
export function duplicar(m, ids, d = 24) {
  const mapa = new Map();
  m.nodos.filter(n => ids.includes(n.id)).forEach(n => {
    const c = { ...n, id: sigId(m, 'n'), x: n.x + d, y: n.y + d };
    m.nodos.push(c); mapa.set(n.id, c.id);
  });
  m.flechas.filter(f => mapa.has(f.de) && mapa.has(f.a)).forEach(f => m.flechas.push({ ...f, id: sigId(m, 'f'), de: mapa.get(f.de), a: mapa.get(f.a) }));
  return [...mapa.values()];
}

// Copia profunda de los nodos con esos ids y de las flechas que quedan entre ellos (formato del portapapeles).
export function copiar(m, ids) {
  const ok = new Set(ids), nodos = m.nodos.filter(n => ok.has(n.id));
  const flechas = m.flechas.filter(f => ok.has(f.de) && ok.has(f.a));
  return JSON.parse(JSON.stringify({ v: 1, nodos, flechas }));
}

// Añade lo copiado con ids nuevos y desplazado; los datos pueden venir del portapapeles del sistema, así que se normalizan.
export function pegar(m, datos, dx = 0, dy = 0) {
  if (!Array.isArray(datos?.nodos)) return []; // normalizar() daría una pizarra nueva con su tarjeta
  const d = normalizar({ nodos: datos.nodos, flechas: datos.flechas }), mapa = new Map();
  d.nodos.forEach(n => {
    if (mapa.has(n.id)) return; // id repetido en datos ajenos
    const c = { ...n, id: sigId(m, 'n'), x: n.x + dx, y: n.y + dy };
    m.nodos.push(c); mapa.set(n.id, c.id);
  });
  d.flechas.forEach(f => m.flechas.push({ ...f, id: sigId(m, 'f'), de: mapa.get(f.de), a: mapa.get(f.a) }));
  return [...mapa.values()];
}

// Punto medio de un lado de la caja c = {x,y,w,h}, y el lado más cercano a un punto (donde se suelta la flecha).
export const puntoLado = (c, l) => ({ t: { x: c.x + c.w / 2, y: c.y }, b: { x: c.x + c.w / 2, y: c.y + c.h }, l: { x: c.x, y: c.y + c.h / 2 }, r: { x: c.x + c.w, y: c.y + c.h / 2 } })[l];
export const ladoMasCercano = (c, x, y) => LADOS.reduce((a, l) => (Math.hypot(puntoLado(c, l).x - x, puntoLado(c, l).y - y) < Math.hypot(puntoLado(c, a).x - x, puntoLado(c, a).y - y) ? l : a));

// nodo: {x,y,w,h?}. Punto donde la recta centro→(haciaX,haciaY) corta el borde del rectángulo.
export function puntoBorde(nodo, haciaX, haciaY) {
  const { x, y, w, h } = rect(nodo), cx = x + w / 2, cy = y + h / 2, dx = haciaX - cx, dy = haciaY - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const t = Math.min(dx ? w / 2 / Math.abs(dx) : Infinity, dy ? h / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t };
}
