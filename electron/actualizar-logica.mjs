// Lógica pura de las actualizaciones (sin Electron, para poder probarla con node:test).
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;
const partes = (s) => { const m = SEMVER.exec(String(s ?? '').trim()); return m ? m.slice(1).map(Number) : null; };

// ¿La etiqueta de la release es posterior a la versión instalada? Cualquier formato raro → false.
export function esMasNueva(tag, actual) {
  const a = partes(tag), b = partes(actual);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// El .zip de esta plataforma entre los assets de la release (null si no hay).
export function elegirAsset(assets, platform, arch) {
  const sufijo = platform === 'darwin' && arch === 'arm64' ? '-arm64-mac.zip' : platform === 'win32' ? '-win.zip' : null;
  return (sufijo && Array.isArray(assets) && assets.find((a) => typeof a?.name === 'string' && a.name.endsWith(sufijo))) || null;
}

// Solo se descarga de GitHub, por https.
export function urlPermitida(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'].includes(x.hostname);
  } catch { return false; }
}

// SHA-256 en minúsculas desde el `digest` del asset de GitHub («sha256:<64 hex>»); null si falta o es inválido.
export const sumaSha256 = (d) => /^sha256:([0-9a-f]{64})$/i.exec(String(d ?? ''))?.[1].toLowerCase() ?? null;
