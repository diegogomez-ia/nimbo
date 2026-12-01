// Pantalla de bienvenida: crear una carpeta de apuntes nueva o abrir una existente (window.apuntes viene de preload.cjs).
const $ = (id) => document.getElementById(id);
let padre = null;
const error = (t) => { $('error').textContent = t || ''; };

window.apuntes.documentos().then((d) => { padre = d; $('padre').textContent = 'en ' + d; $('padre').title = d; });
$('cambiar').addEventListener('click', async () => {
  const r = await window.apuntes.ubicacion();
  if (r) { padre = r; $('padre').textContent = 'en ' + r; $('padre').title = r; }
});
$('crear').addEventListener('click', async () => {
  error('');
  const r = await window.apuntes.crear(padre, $('nombre').value);
  if (r?.error) error(r.error);
});
$('nombre').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('crear').click(); });
$('abrir').addEventListener('click', () => { error(''); window.apuntes.abrir(); });
$('nombre').select();
