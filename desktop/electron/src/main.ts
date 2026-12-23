import { app, BrowserWindow, nativeTheme, session } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { allowedPermission } from './allow';
import { onWindowTheme, registerBridge } from './bridge';
import { ensureDaemon } from './daemon';
import { uiDir } from './paths';
import { CSP, ENTRY, registerScheme, serveUi } from './protocol';
import { createTray, destroyTray } from './tray';

registerScheme();

const SMOKE = process.argv.includes('--smoke');
const START_HIDDEN = process.argv.includes('--hidden');

let win: BrowserWindow | null = null;
let hasTray = false;
let quitting = false;

// The caption buttons sit on a transparent overlay so the page's own
// header (and its dot field) shows through. Their glyphs follow the page's
// theme, which the page reports through `window_theme`.
let pageDark = nativeTheme.shouldUseDarkColors;
const overlay = () => ({
  color: '#00000000',
  symbolColor: pageDark ? '#d6d5d0' : '#2b2b29',
  height: 52,
});

/** The app's icon for the window and taskbar: packaged next to the app, or from the repo in dev. */
function windowIcon(): string | undefined {
  const name = process.platform === 'win32' ? 'icon.ico' : '128x128@2x.png';
  const cands = [path.join(process.resourcesPath ?? '', name), path.resolve(app.getAppPath(), '..', 'src-tauri', 'icons', name)];
  return cands.find((p) => fs.existsSync(p));
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    icon: windowIcon(),
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Mitochondria',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff',
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: overlay() }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  w.setMenuBarVisibility(false);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('will-attach-webview', (e) => e.preventDefault());
  // Closing the window keeps Mitochondria (and its daemon) running from the tray.
  w.on('close', (e) => {
    if (hasTray && !quitting) {
      e.preventDefault();
      w.hide();
    }
  });
  w.on('closed', () => {
    win = null;
  });
  void w.loadURL(ENTRY);
  return w;
}

function showMain(): void {
  if (!win) {
    win = createWindow();
    win.once('ready-to-show', () => win?.show());
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Quit this window and the app. The daemon is detached and keeps running. */
function quitWindow(): void {
  quitting = true;
  destroyTray();
  app.quit();
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMain);

  app.whenReady().then(async () => {
    // Everything is refused, except the clipboard for our own pages (see allow.ts).
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => cb(allowedPermission(perm, details.requestingUrl ?? '', ENTRY)));
    session.defaultSession.setPermissionCheckHandler((_wc, perm, origin) => allowedPermission(perm, `${origin}/`, ENTRY));
    session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
      cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
    });
    if (!(await ensureDaemon())) {
      app.exit(SMOKE ? 1 : 0);
      return;
    }
    registerBridge();
    onWindowTheme((dark) => {
      pageDark = dark;
      if (win && !win.isDestroyed() && process.platform !== 'darwin') win.setTitleBarOverlay(overlay());
    });
    serveUi(uiDir());
    nativeTheme.on('updated', () => {
      if (win && process.platform !== 'darwin') win.setTitleBarOverlay(overlay());
    });
    if (!SMOKE) hasTray = createTray(showMain, quitWindow);
    win = createWindow();
    if (SMOKE) smoke(win);
    else if (!START_HIDDEN || !hasTray) win.once('ready-to-show', () => win?.show());
  });

  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('window-all-closed', () => {
    if (!hasTray) app.quit();
  });
}

/** `--smoke`: round-trip a few commands through the real renderer bridge, print the result, exit. */
function smoke(w: BrowserWindow): void {
  const script = `(async () => {
    const out = {};
    out.state = await window.mito.invoke('state');
    out.autostart = await window.mito.invoke('autostart_get');
    out.api = await window.mito.invoke('api', { method: 'GET', path: '/api/jobs' });
    try { await window.mito.invoke('open_url', { url: 'https://example.com' }); out.badUrl = 'allowed'; } catch (e) { out.badUrl = 'rejected: ' + e; }
    try { await window.mito.invoke('rm_rf'); } catch (e) { out.badCmd = 'rejected: ' + e; }
    out.keys = Object.keys(window.mito);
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
