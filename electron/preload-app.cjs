// Puente de la ventana principal: diccionario del corrector y cambio de bóveda (carpeta de apuntes).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nimbo', {
  aprender: (palabra) => ipcRenderer.invoke('aprender', palabra),
  bovedas: () => ipcRenderer.invoke('bovedas'),
  abrirBoveda: (ruta) => ipcRenderer.invoke('abrir-boveda', ruta),
  tema: (t) => ipcRenderer.invoke('tema', t),
  otraBoveda: () => ipcRenderer.invoke('otra-boveda'),
});
