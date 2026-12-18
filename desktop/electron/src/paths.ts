import { app } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const APP_ID = 'dev.mito.desktop';
/** The app's id when it was still called Weft; its folder is moved over once. */
const LEGACY_APP_ID = 'dev.weft.desktop';

/** The data folder shared with the daemon (same as the Tauri app's). `MITO_DATA_DIR` overrides it. */
export function dataDir(): string {
  const env = process.env.MITO_DATA_DIR;
  if (env) return env;
  const base = appRoot();
  const dir = path.join(base, APP_ID);
  const old = path.join(base, LEGACY_APP_ID);
  // Same rule as the daemon: move the old folder once; if that fails, keep using it.
  if (!fs.existsSync(dir) && fs.existsSync(old)) {
    try {
      fs.renameSync(old, dir);
    } catch {
      return old;
    }
  }
  return dir;
}

/** The per-user folder the app's data folder sits in, on each platform. */
function appRoot(): string {
  switch (process.platform) {
    case 'win32':
      return process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support');
    default:
      return process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share');
  }
}

/** Directory holding the built UI. `MITO_UI_DIR` overrides it (used with the dev placeholder). */
export function uiDir(): string {
  if (process.env.MITO_UI_DIR) return path.resolve(process.env.MITO_UI_DIR);
  // packaged: the UI is bundled at <app>/ui; dev: desktop/electron -> desktop/ui/dist
  if (app.isPackaged) return path.join(app.getAppPath(), 'ui');
  return path.resolve(app.getAppPath(), '..', 'ui', 'dist');
}
