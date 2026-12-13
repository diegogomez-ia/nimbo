// Goma de la pizarra (main.jsx): lógica pura, sin DOM, probada en test-goma.mjs.

const distSeg = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

// Parte un trazo (puntos absolutos) por donde pasa la goma: un círculo de radio r que va de a a b. Devuelve null si no lo toca;
// si lo toca, los trozos que quedan fuera (cada uno con 2 puntos o más, con sus presiones si las hay). Los tramos cercanos a la goma
// se subdividen en pasos de r/2 para cortar solo lo que cubre el círculo y no hasta el siguiente punto del trazo.
export function cortarTrazo(puntos, presiones, a, b, r) {
  const conPresion = presiones?.length === puntos.length, paso = r / 2;
  const x0 = Math.min(a[0], b[0]) - r, x1 = Math.max(a[0], b[0]) + r, y0 = Math.min(a[1], b[1]) - r, y1 = Math.max(a[1], b[1]) + r;
  const todos = [];
  let toca = false;
  const meter = (p, pr) => { const fuera = distSeg(p, a, b) > r; toca ||= !fuera; todos.push({ p, pr, fuera }); };
  for (let i = 0; i < puntos.length; i++) {
    const p = puntos[i], q = puntos[i + 1], pr = conPresion ? presiones[i] : undefined;
    meter(p, pr);
    if (!q || Math.max(p[0], q[0]) < x0 || Math.min(p[0], q[0]) > x1 || Math.max(p[1], q[1]) < y0 || Math.min(p[1], q[1]) > y1) continue;
    const k = Math.min(1000, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / paso));
    for (let j = 1; j < k; j++) {
      const t = j / k;
      meter([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], conPresion ? pr + (presiones[i + 1] - pr) * t : undefined);
    }
  }
  if (!toca) return null;
  const trozos = [];
  let actual = [];
  for (const n of [...todos, { fuera: false }]) {
    if (n.fuera) { actual.push(n); continue; }
    if (actual.length >= 2) trozos.push({ puntos: actual.map((m) => m.p), presiones: conPresion ? actual.map((m) => m.pr) : [] });
    actual = [];
  }
  return trozos;
}
