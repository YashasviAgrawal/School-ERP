import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { brand } from "./brand";
import type { TokenStore } from "./session-core";

const KEY = `erp.refresh.${brand.slug}`;

/**
 * The refresh token on a phone: the Keychain (iOS) or Keystore (Android),
 * readable after the first unlock so a notification tap can renew the
 * session. The web build never holds it: the API keeps it in an httpOnly
 * cookie, so this store is empty there.
 */
export const refreshStore: TokenStore =
  Platform.OS === "web"
    ? { get: async () => null, set: async () => {} }
    : {
        get: () => SecureStore.getItemAsync(KEY),
        set: (token) =>
          token ? SecureStore.setItemAsync(KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }) : SecureStore.deleteItemAsync(KEY),
      };
