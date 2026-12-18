import { app, Menu, nativeImage, Tray } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { control } from './control';

let tray: Tray | null = null;
let timer: NodeJS.Timeout | null = null;

function iconPath(): string | null {
  const cands = [
    path.join(process.resourcesPath ?? '', 'icon.png'),
    path.resolve(app.getAppPath(), '..', 'src-tauri', 'icons', '32x32.png'),
  ];
  return cands.find((p) => fs.existsSync(p)) ?? null;
}

async function paused(): Promise<boolean | null> {
  try {
    const s = (await control('GET', '/control/state', undefined, 3000)) as { sharing?: { paused?: boolean } };
    return s.sharing?.paused === true;
  } catch {
    return null;
  }
}

async function togglePause(): Promise<void> {
  const s = (await control('GET', '/control/state', undefined, 3000)) as { sharing?: Record<string, unknown> };
  const sharing = { ...(s.sharing ?? {}), paused: !(s.sharing?.paused === true) };
  await control('POST', '/control/sharing', { sharing });
}

/** Returns false when the tray could not be created (the caller then quits when the window closes). */
export function createTray(show: () => void, quitWindow: () => void): boolean {
  const p = iconPath();
  if (!p) return false;
  try {
    tray = new Tray(nativeImage.createFromPath(p));
  } catch {
    return false;
  }
  tray.setToolTip('Mitochondria');
  const render = (isPaused: boolean | null) => {
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Mitochondria', click: show },
        {
          label: 'Pause sharing',
          type: 'checkbox',
          checked: isPaused === true,
          enabled: isPaused !== null,
          click: () => {
            void togglePause().finally(refresh);
          },
        },
        { type: 'separator' },
        { label: 'Quit window (Mitochondria keeps running)', click: quitWindow },
      ]),
    );
  };
  const refresh = () => void paused().then(render);
  render(null);
  refresh();
  timer = setInterval(refresh, 5000);
  tray.on('click', show);
  return true;
}

export function destroyTray(): void {
  if (timer) clearInterval(timer);
  tray?.destroy();
  tray = null;
}
