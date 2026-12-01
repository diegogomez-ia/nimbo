// Dictado de voz a texto: graba en el navegador, convierte a WAV 16 kHz y lo transcribe el servidor local (whisper.cpp).
const $ = (s) => document.querySelector(s);
const cuerpo = $('#cuerpo'), estado = $('#estado');
const aviso = (m) => { const a = $('#aviso'); a.textContent = m || ''; a.hidden = !m; clearTimeout(aviso.t); if (m) aviso.t = setTimeout(() => aviso(''), 8000); };
const status = (t) => { estado.textContent = t; estado.classList.remove('error'); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Muestras Float32 mono a 16 kHz -> WAV PCM16 (ArrayBuffer).
export function wav16k(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); txt(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => { const s = Math.max(-1, Math.min(1, x)); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); });
  return buf;
}

const btn = document.createElement('button');
btn.type = 'button'; btn.className = 'tb dictado';
btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg><span class="punto" aria-hidden="true"></span>';
btn.setAttribute('aria-pressed', 'false');
const etiqueta = (t) => { btn.title = t; btn.setAttribute('aria-label', t); };
etiqueta('Dictar: voz a texto en tu ordenador');
btn.addEventListener('mousedown', (e) => e.preventDefault());
const grupo = document.createElement('div'); grupo.className = 'grupo'; grupo.setAttribute('role', 'group');
grupo.append(btn); $('#barra-in').append(grupo);

let sel = null; // última selección dentro de la nota
document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (s.rangeCount && cuerpo.contains(s.getRangeAt(0).commonAncestorContainer)) sel = s.getRangeAt(0).cloneRange();
});

let fase = 'reposo', rec = null, stream = null, trozos = [];
const poner = (f) => {
  fase = f;
  btn.classList.toggle('grabando', f === 'grabando'); btn.classList.toggle('transcribiendo', f === 'transcribiendo');
  btn.setAttribute('aria-pressed', String(f === 'grabando')); btn.disabled = f === 'transcribiendo';
  etiqueta(f === 'grabando' ? 'Parar dictado' : 'Dictar: voz a texto en tu ordenador');
};

async function api(method, url, body, type) {
  const r = await fetch(url, { method, body, headers: type ? { 'Content-Type': type } : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
  return j;
}

async function asegurarModelo() {
  let d = await api('GET', '/api/dictado');
  if (!d.whisper) throw new Error('Falta whisper.cpp. En Mac: abre la Terminal y ejecuta «brew install whisper.cpp». En Windows: descarga whisper-bin-x64.zip de las releases de whisper.cpp y pon whisper-cli.exe en la carpeta ~/.apuntes/modelos (en tu carpeta de usuario).');
  if (d.modelo) return true;
  if (!confirm(`La primera vez hay que descargar el modelo de voz (≈${d.mb || 500} MB). Se guarda en tu ordenador y el audio nunca sale de él. ¿Descargar ahora?`)) return false;
  await api('POST', '/api/dictado/modelo');
  for (;;) {
    await wait(1000);
    d = await api('GET', '/api/dictado');
    if (d.modelo) { status(''); return true; }
    if (d.descarga?.error) throw new Error(d.descarga.error);
    if (!d.descarga) throw new Error('La descarga del modelo se ha interrumpido');
    const { hecho, total } = d.descarga;
    status('Descargando modelo de voz: ' + (total ? Math.round((hecho / total) * 100) + ' %' : Math.round(hecho / 1e6) + ' MB'));
  }
}

async function empezar() {
  poner('transcribiendo'); // bloquea el botón mientras se prepara
  try { if (!(await asegurarModelo())) return poner('reposo'); } catch (e) { status(''); aviso(e.message); return poner('reposo'); }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch { aviso('No se puede usar el micrófono. Permítelo en el navegador; en Mac: Ajustes del Sistema → Privacidad y seguridad → Micrófono.'); return poner('reposo'); }
  trozos = []; rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => e.data.size && trozos.push(e.data);
  rec.onstop = transcribir;
  rec.start(); poner('grabando'); status('Grabando… pulsa de nuevo para parar');
}

function parar() { if (rec && rec.state !== 'inactive') rec.stop(); }

async function transcribir() {
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  poner('transcribiendo'); status('Transcribiendo…');
  try {
    const ctx = new AudioContext();
    const dec = await ctx.decodeAudioData(await new Blob(trozos).arrayBuffer()); ctx.close();
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(dec.duration * 16000)), 16000);
    const src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const { texto } = await api('POST', '/api/dictado', wav16k(pcm), 'audio/wav');
    if (texto) insertar(texto); else aviso('No se ha entendido nada; prueba a hablar más cerca del micrófono.');
  } catch (e) { aviso(e.message || 'No se pudo transcribir el audio'); }
  status(''); poner('reposo'); rec = null; trozos = [];
}

function insertar(texto) {
  cuerpo.focus();
  const s = getSelection();
  if (sel && cuerpo.contains(sel.commonAncestorContainer)) { s.removeAllRanges(); s.addRange(sel); }
  else { s.selectAllChildren(cuerpo); s.collapseToEnd(); }
  const antes = s.isCollapsed && s.anchorNode ? (s.anchorNode.textContent || '').charAt(s.anchorOffset - 1) : '';
  document.execCommand('insertText', false, (antes && !/\s/.test(antes) ? ' ' : '') + texto);
}

btn.addEventListener('click', () => { if (fase === 'reposo') empezar(); else if (fase === 'grabando') parar(); });
cuerpo.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fase === 'grabando') { e.preventDefault(); parar(); } });
