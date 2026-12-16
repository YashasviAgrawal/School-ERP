import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { brand } from "./brand";

/**
 * Small settings kept on the device (the app's language, say): SecureStore
 * on a phone, localStorage in a browser. Nothing secret goes here.
 */
const key = (name: string) => `erp.${brand.slug}.${name}`;

export const prefs = {
  async get(name: string): Promise<string | null> {
    if (Platform.OS === "web") return typeof localStorage === "undefined" ? null : localStorage.getItem(key(name));
    return SecureStore.getItemAsync(key(name)).catch(() => null);
  },
  async set(name: string, value: string | null): Promise<void> {
    if (Platform.OS === "web") {
      if (typeof localStorage === "undefined") return;
      if (value === null) localStorage.removeItem(key(name));
      else localStorage.setItem(key(name), value);
      return;
    }
    await (value === null ? SecureStore.deleteItemAsync(key(name)) : SecureStore.setItemAsync(key(name), value)).catch(() => undefined);
  },
};
