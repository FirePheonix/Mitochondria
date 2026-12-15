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

interface WeftWorkerNative {
  isSupported(): boolean;
  isEnabled(): boolean;
  deviceName(): string;
  start(coordinator: string, token: string, name: string, minBattery: number, onlyCharging: boolean): void;
  stop(): void;
  status(): WorkerStatus;
  logs(): string[];
  notificationsAllowed(): boolean;
  requestNotifications(): void;
  batteryUnrestricted(): boolean;
  requestBatteryUnrestricted(): void;
}

export const WeftWorker = requireOptionalNativeModule<WeftWorkerNative>("WeftWorker");
