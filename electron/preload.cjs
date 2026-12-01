// Puente mínimo para la pantalla de bienvenida: solo estas cuatro llamadas llegan al proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('apuntes', {
  documentos: () => ipcRenderer.invoke('documentos'),
  ubicacion: () => ipcRenderer.invoke('ubicacion'),
  abrir: () => ipcRenderer.invoke('abrir'),
  crear: (padre, nombre) => ipcRenderer.invoke('crear', padre, nombre),
});
