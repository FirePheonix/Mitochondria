import { app, BrowserWindow, session } from 'electron';
import * as path from 'node:path';
import { CSP, ENTRY, registerScheme, serveUi } from './protocol';
import { uiDir } from './paths';
import { registerBridge } from './bridge';
import { ensureDaemon } from './daemon';

registerScheme();

let win: BrowserWindow | null = null;

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Weft',
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('will-attach-webview', (e) => e.preventDefault());
  w.once('ready-to-show', () => w.show());
  void w.loadURL(ENTRY);
  return w;
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
  });
  if (!(await ensureDaemon())) {
    app.exit(process.argv.includes('--smoke') ? 1 : 0);
    return;
  }
  registerBridge();
  serveUi(uiDir());
  win = createWindow();
  if (process.argv.includes('--smoke')) smoke(win);
});

app.on('window-all-closed', () => {
  /* the tray keeps the app (and the daemon) alive; real quit comes from the tray */
});

/** `--smoke`: round-trip a few commands through the real renderer bridge, print the result, exit. */
function smoke(w: BrowserWindow): void {
  const script = `(async () => {
    const out = {};
    out.state = await window.weft.invoke('state');
    out.autostart = await window.weft.invoke('autostart_get');
    out.api = await window.weft.invoke('api', { method: 'GET', path: '/api/jobs' });
    try { await window.weft.invoke('open_url', { url: 'https://example.com' }); out.badUrl = 'allowed'; } catch (e) { out.badUrl = 'rejected: ' + e; }
    try { await window.weft.invoke('rm_rf'); } catch (e) { out.badCmd = 'rejected: ' + e; }
    out.keys = Object.keys(window.weft);
    out.node = typeof require + '/' + typeof process;
    return out;
  })()`;
  w.webContents.once('did-finish-load', () => {
    w.webContents
      .executeJavaScript(script)
      .then((r) => {
        console.log('SMOKE_OK ' + JSON.stringify(r));
        app.exit(0);
      })
      .catch((e) => {
        console.log('SMOKE_FAIL ' + String(e));
        app.exit(1);
      });
  });
}
export { smoke };
