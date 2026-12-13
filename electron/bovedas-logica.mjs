// Lógica pura de la lista de bóvedas (carpetas de apuntes): sin Electron ni disco, se prueba en test-bovedas.mjs.
// Añade sin duplicar (ignora rutas vacías o que no sean texto).
export const anadir = (lista, ruta) => (typeof ruta !== 'string' || !ruta || lista.includes(ruta) ? [...lista] : [...lista, ruta]);
// Quita las que ya no existen (`existe` es una función ruta -> boolean).
export const limpiar = (lista, existe) => lista.filter((r) => typeof r === 'string' && r && existe(r));
// Solo se puede abrir una ruta que esté en la lista.
export const permitida = (lista, ruta) => typeof ruta === 'string' && lista.includes(ruta);
