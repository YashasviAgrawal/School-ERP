import AsyncStorage from "@react-native-async-storage/async-storage";
import { brand } from "./brand";
import type { Kv } from "./offline-core";

const key = (name: string) => `erp.${brand.slug}.${name}`;

/**
 * Larger text kept on the device for working offline (saved copies, the
 * outbox): AsyncStorage on a phone, localStorage in a browser. Never tokens:
 * those stay in SecureStore.
 */
export const deviceKv: Kv = {
  get: (name) => AsyncStorage.getItem(key(name)).catch(() => null),
  set: async (name, value) => {
    await (value === null ? AsyncStorage.removeItem(key(name)) : AsyncStorage.setItem(key(name), value)).catch(() => undefined);
  },
};
