// How this phone shares itself: the owner's limits, kept on the phone, and
// switching the worker on with them. Used by This phone and the welcome.
import type { Session } from "./api";
import { kvGet, kvSet } from "./kv";
import { MitoWorker } from "./worker";

const KEY = "mito-share-settings";

/** shareMemMb: undefined until the owner picks one here (then the worker keeps what it saved). */
export interface ShareSettings { minBattery: number; onlyCharging: boolean; shareMemMb?: number; remoteShare: boolean }

export const SHARE_DEFAULTS: ShareSettings = { minBattery: 30, onlyCharging: false, remoteShare: true };

export async function loadShare(): Promise<ShareSettings> {
  const d = SHARE_DEFAULTS;
  try {
    const s = JSON.parse((await kvGet(KEY)) ?? "{}") as Partial<ShareSettings>;
    return {
      minBattery: typeof s.minBattery === "number" ? s.minBattery : d.minBattery,
      onlyCharging: typeof s.onlyCharging === "boolean" ? s.onlyCharging : d.onlyCharging,
      shareMemMb: typeof s.shareMemMb === "number" ? s.shareMemMb : undefined,
      remoteShare: typeof s.remoteShare === "boolean" ? s.remoteShare : d.remoteShare,
    };
  } catch {
    return d; // unreadable: the defaults
  }
}

export const saveShare = (s: ShareSettings) => { kvSet(KEY, JSON.stringify(s)).catch(() => {}); };

export function startSharing(session: Session, s: ShareSettings) {
  if (!MitoWorker || !session.workerToken) return;
  MitoWorker.start(session.url, session.workerToken, MitoWorker.deviceName(), s.minBattery, s.onlyCharging, s.shareMemMb ?? -1, s.remoteShare);
}
