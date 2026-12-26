// Shares this phone's CPU and memory with the Mitochondria network by running the
// worker in an Android foreground service. Null on iOS, the web and Expo Go.
import { requireOptionalNativeModule } from "expo";

export interface WorkerStatus {
  state: "stopped" | "starting" | "running" | "restarting" | "failed";
  error: string | null;
  startedAt: number;
  restarts: number;
  lastLine: string | null;
}

export interface BoxState {
  /** This build carries proot, so the box can be installed. */
  supported: boolean;
  installed: boolean;
  phase: "idle" | "downloading" | "verifying" | "unpacking" | "removing" | "failed";
  bytesDone: number;
  bytesTotal: number;
  files: number;
  error: string | null;
}

/** What the native side returns for the Storage card. */
export interface StorageScan {
  /** The worker's `clean --json` line ("" if it did not run). */
  json: string;
  appCacheMb: number;
  /** The app's cache folder is used by a running job. */
  appCacheInUse: boolean;
  appCacheFreedMb: number;
}

export interface MitoWorkerNative {
  isSupported(): boolean;
  isEnabled(): boolean;
  deviceName(): string;
  /**
   * Switch sharing on, or change its settings while it is on (running jobs carry on).
   * `shareMemMb`: most memory Mitochondria may use here; 0 means no limit, -1 keeps whatever the
   * worker last saved. `remoteShare`: let other devices change the limits.
   */
  start(coordinator: string, token: string, name: string, minBattery: number, onlyCharging: boolean, shareMemMb: number, remoteShare: boolean): void;
  stop(): void;
  /** Stop and clear the stored coordinator and token (sign-out). */
  forget(): void;
  status(): WorkerStatus;
  logs(): string[];
  boxState(): BoxState;
  boxInstall(): void;
  boxCancel(): void;
  boxRemove(): void;
  boxSizeMb(): Promise<number>;
  /** Measure what could be cleared; deletes nothing. */
  cleanPreview(): Promise<StorageScan>;
  /** Clear the given kinds (workspaces, snapshots, box-packages, box-tmp, app-cache). */
  clean(kinds: string[]): Promise<StorageScan>;
  notificationsAllowed(): boolean;
  requestNotifications(): void;
  batteryUnrestricted(): boolean;
  requestBatteryUnrestricted(): void;
}

export const MitoWorker = requireOptionalNativeModule<MitoWorkerNative>("MitoWorker");
