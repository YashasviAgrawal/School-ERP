import { getLocale } from "../i18n";
import { appUpdate } from "./app-update";
import { createStore, useStore } from "./store";

/**
 * Whether the last request reached the server. Every call goes through
 * `watchedFetch`, so the app knows it is offline the moment a request fails
 * for want of a network, and online again the moment one gets an answer.
 */
export const connection = createStore<{ online: boolean }>({ online: true });

export const useConnection = () => useStore(connection);

function setOnline(online: boolean) {
  if (connection.get().online !== online) connection.set({ online });
}

/**
 * fetch, noting whether the network carried it (a request the app itself
 * cancelled says nothing either way), and asking for answers in the app's
 * language: the design's Accept-Language on every call, so a phone in Hindi
 * gets the school's messages in Hindi.
 */
export const watchedFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set("accept-language", getLocale());
  return globalThis.fetch(input, { ...init, headers }).then(
    (res) => {
      setOnline(true);
      // 426: this version of the app no longer works; the update screen takes over
      if (res.status === 426) appUpdate.refused();
      return res;
    },
    (e: unknown) => {
      if (!(e instanceof Error && e.name === "AbortError")) setOnline(false);
      throw e;
    },
  );
};
