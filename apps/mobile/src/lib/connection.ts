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

/** fetch, noting whether the network carried it. A request the app itself cancelled says nothing either way. */
export const watchedFetch: typeof fetch = (input, init) =>
  globalThis.fetch(input, init).then(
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
