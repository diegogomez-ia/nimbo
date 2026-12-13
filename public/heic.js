// Chromium no sabe leer HEIC (las fotos del iPhone): el servidor de Nimbo las pasa a JPEG (sips, solo en Mac) antes de usarlas.
export const esHeic = (f) => /^image\/hei[cf]/i.test(f?.type || '') || /\.hei[cf]$/i.test(f?.name || '');
export async function sinHeic(f) {
  if (!esHeic(f)) return f;
  const r = await fetch('/api/heic', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se ha podido convertir la foto HEIC');
  return new File([await r.blob()], (f.name || 'foto').replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' });
}
