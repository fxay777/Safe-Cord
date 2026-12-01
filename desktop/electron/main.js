const { app, BrowserWindow, session, desktopCapturer, ipcMain } = require('electron');
const path = require('path');

// Sem isso, o Chromium pode bloquear o autoplay do áudio dos outros participantes da
// call (o <audio> criado via JS pra tocar a voz recebida) sem mostrar nenhum erro — você
// entrava na call, via todo mundo, mas não ouvia ninguém. Precisa vir antes do app ficar pronto.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// O app se chamava SafeCord: o Electron guarda login e preferências numa pasta com o nome do app.
// Na primeira vez como BattleCord, copia a pasta antiga pra nova (senão todo mundo seria deslogado).
{
  const fs = require('fs');
  const target = app.getPath('userData');
  const base = path.dirname(target);
  const legacy = ['safecord-desktop', 'SafeCord'].map((n) => path.join(base, n)).find((p) => p !== target && fs.existsSync(p));
  if (legacy && !fs.existsSync(path.join(target, 'Local Storage'))) {
    try { fs.cpSync(legacy, target, { recursive: true, force: false, errorOnExist: false }); } catch (e) { console.warn('[migração] não deu pra copiar os dados do SafeCord:', e.message); }
  }
}

// BATTLECORD_USE_DIST=1 abre a versão compilada mesmo sem empacotar (usado nos testes do app)
const isDev = !app.isPackaged && process.env.BATTLECORD_USE_DIST !== '1';

// ─── Compartilhamento de tela ───────────────────────────────────────────────
// No Electron, navigator.mediaDevices.getDisplayMedia() NÃO funciona sozinho: o processo
// principal precisa dizer QUAL tela/janela entregar, via setDisplayMediaRequestHandler.
// Sem isso a chamada falha na hora — era por isso que o botão de compartilhar não fazia nada.
//
// O fluxo fica igual ao do Discord:
//   1. o app pede a lista de telas e janelas (com miniatura) → 'screen:get-sources'
//   2. a pessoa escolhe uma no seletor             → 'screen:select-source'
//   3. o app chama getDisplayMedia() e o handler abaixo entrega a fonte escolhida
let selectedSourceId = null;

ipcMain.handle('screen:get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true,
  });
  return sources
    .filter((s) => s.name !== 'BattleCord') // não mostra a própria janela do app
    .map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
    }));
});

ipcMain.handle('screen:select-source', (event, sourceId) => {
  selectedSourceId = typeof sourceId === 'string' ? sourceId : null;
  return true;
});

function installDisplayMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const chosen = sources.find((s) => s.id === selectedSourceId)
        || sources.find((s) => s.id.startsWith('screen:'))
        || sources[0];
      selectedSourceId = null; // cada compartilhamento pede uma escolha nova

      if (!chosen) return callback({});

      // Áudio do sistema ("loopback") só existe no Windows; em outro SO vai só o vídeo.
      const wantsAudio = request.audioRequested && process.platform === 'win32';
      callback(wantsAudio ? { video: chosen, audio: 'loopback' } : { video: chosen });
    } catch (err) {
      console.error('Falha ao escolher a fonte de compartilhamento:', err);
      callback({});
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#070C16',
    title: 'BattleCord',
    icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: app.isPackaged ? ['--battlecord-packaged'] : [],
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Microfone e tela: as duas checagens são necessárias. O "request" cobre o pedido
  // assíncrono (primeira vez que getUserMedia/getDisplayMedia é chamado) e o "check" cobre
  // a verificação síncrona que o Chromium faz por dentro — faltando uma delas, o pedido
  // pode ser negado sem erro nenhum aparecer no app.
  const allowed = new Set(['media', 'display-capture']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(allowed.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => allowed.has(permission));

  // Player do YouTube (música nas calls): o YouTube exige que o app se identifique pelo Referer.
  // Abrindo de arquivo local o Chromium não manda nenhum — sem isso o player dá erro 153.
  // Endereço do site (battlecord.config.json). Sem domínio ainda: usa o do servidor, ou um provisório.
  const cfg = (() => { try { return require('../battlecord.config.json'); } catch { return {}; } })();
  let WEB_ORIGIN = (process.env.BATTLECORD_WEB_ORIGIN || cfg.webOrigin || cfg.apiUrl || 'http://localhost:4000').replace(/\/$/, '');
  // Servidor escolhido na tela "Conectar a um servidor" (app instalado sem domínio configurado)
  ipcMain.on('app:server-origin', (_e, url) => {
    if (!cfg.webOrigin && !process.env.BATTLECORD_WEB_ORIGIN && /^https?:\/\/[^/]+/.test(url || '')) WEB_ORIGIN = new URL(url).origin;
  });
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] },
    (details, callback) => {
      const headers = details.requestHeaders;
      if (!headers.Referer && !headers.referer) headers.Referer = `${WEB_ORIGIN}/`;
      callback({ requestHeaders: headers });
    },
  );

  if (isDev) {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  installDisplayMediaHandler();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
