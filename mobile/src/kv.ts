// Small values kept on this device: the phone's secure store, or the
// browser's storage when the app runs on the web (where there is no secure
// store; used for previews).
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const web = Platform.OS === "web";

export async function kvGet(k: string): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(k) ?? null;
  return SecureStore.getItemAsync(k);
}

export async function kvSet(k: string, v: string): Promise<void> {
  if (web) { globalThis.localStorage?.setItem(k, v); return; }
  await SecureStore.setItemAsync(k, v);
}

export async function kvDel(k: string): Promise<void> {
  if (web) { globalThis.localStorage?.removeItem(k); return; }
  await SecureStore.deleteItemAsync(k);
}
