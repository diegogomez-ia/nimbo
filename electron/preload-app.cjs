// Puente de la ventana principal: solo «añadir una palabra al diccionario» del corrector.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nimbo', { aprender: (palabra) => ipcRenderer.invoke('aprender', palabra) });
