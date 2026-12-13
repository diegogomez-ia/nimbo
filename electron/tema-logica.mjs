// Lógica pura del tema (sin Electron): se prueba en test-tema.mjs.
export const temaValido = (t) => t === 'claro' || t === 'oscuro';
// Valor de nativeTheme.themeSource: sin elección válida, el del sistema.
export const fuenteTema = (t) => (t === 'oscuro' ? 'dark' : t === 'claro' ? 'light' : 'system');
// Color de fondo de la ventana (evita el destello blanco al abrir en oscuro); `sistemaOscuro` solo cuenta sin elección.
export const fondoVentana = (t, sistemaOscuro) => ((temaValido(t) ? t === 'oscuro' : !!sistemaOscuro) ? '#121212' : '#FCFCFA');
