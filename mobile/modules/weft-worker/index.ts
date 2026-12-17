// Shares this phone's CPU and memory with the Weft network by running the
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

interface WeftWorkerNative {
  isSupported(): boolean;
  isEnabled(): boolean;
  deviceName(): string;
  /**
   * `shareMemMb`: most memory Weft may use here; 0 means no limit, -1 keeps whatever the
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
  notificationsAllowed(): boolean;
  requestNotifications(): void;
  batteryUnrestricted(): boolean;
  requestBatteryUnrestricted(): void;
}

export const WeftWorker = requireOptionalNativeModule<WeftWorkerNative>("WeftWorker");
