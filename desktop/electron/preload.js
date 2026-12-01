// Ponte segura entre o processo principal e o React (context isolation ativo).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('battlecord', {
  isDesktop: true,
  // App instalado (não é desenvolvimento): sem servidor configurado, pergunta o endereço
  isPackaged: process.argv.includes('--battlecord-packaged'),
  // Avisa o processo principal qual servidor está em uso (o YouTube exige esse endereço)
  setServerOrigin: (url) => ipcRenderer.send('app:server-origin', url),
  platform: process.platform, // 'win32' | 'darwin' | 'linux' — som do sistema só existe no Windows
  // Lista telas e janelas abertas, com miniatura, pro seletor de compartilhamento
  getScreenSources: () => ipcRenderer.invoke('screen:get-sources'),
  // Diz ao processo principal qual fonte entregar no próximo getDisplayMedia()
  selectScreenSource: (id) => ipcRenderer.invoke('screen:select-source', id),
});
