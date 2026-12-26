// This phone's worker: the native module, or a pretend one when the app is
// previewed with sample data (see mock.ts). Null where there is none (iOS, the web).
import { MitoWorker as native, type MitoWorkerNative } from "../modules/mito-worker";

export const MOCK = process.env.EXPO_PUBLIC_MOCK === "1";

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const MitoWorker: MitoWorkerNative | null = MOCK ? require("./mock").mockWorker : native;
