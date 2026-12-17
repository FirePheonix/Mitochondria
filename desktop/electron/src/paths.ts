import { app } from 'electron';
import * as os from 'node:os';
import * as path from 'node:path';

export const APP_ID = 'dev.weft.desktop';

/** The data folder shared with the daemon (same as the Tauri app's). `WEFT_DATA_DIR` overrides it. */
export function dataDir(): string {
  const env = process.env.WEFT_DATA_DIR;
  if (env) return env;
  switch (process.platform) {
    case 'win32':
      return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), APP_ID);
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', APP_ID);
    default:
      return path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'), APP_ID);
  }
}

/** Directory holding the built UI. `WEFT_UI_DIR` overrides it (used with the dev placeholder). */
export function uiDir(): string {
  if (process.env.WEFT_UI_DIR) return path.resolve(process.env.WEFT_UI_DIR);
  // packaged: the UI is bundled at <app>/ui; dev: desktop/electron -> desktop/ui/dist
  if (app.isPackaged) return path.join(app.getAppPath(), 'ui');
  return path.resolve(app.getAppPath(), '..', 'ui', 'dist');
}
