// Pone el tema antes de pintar (sin destello): la elección guardada por Nimbo (store «tema») o, si no hay, la del sistema.
(() => { let t = null; try { t = JSON.parse(localStorage.getItem('apuntes.tema')); } catch {} document.documentElement.dataset.tema = t === 'oscuro' || t === 'claro' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro'; })();
