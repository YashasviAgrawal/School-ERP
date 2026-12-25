import { useEffect, useSyncExternalStore } from "react";
import type { GrantScope } from "@erp/contracts";
import { session } from "./api";

/** Pick up the saved session once, when the app opens. */
export function useSessionStart() {
  useEffect(() => {
    void session.start();
  }, []);
}

/** The signed-in person (or why there isn't one), kept in step with renewals and sign-out. */
export function useSession() {
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const me = state.status === "signed_in" ? state.me : null;
  return {
    state,
    me,
    can: (permission: string, scope?: GrantScope) => {
      const granted = me?.permissions[permission];
      return Boolean(granted) && (scope !== "all" || granted === "all");
    },
    signedIn: session.signedIn.bind(session),
    signOut: session.signOut.bind(session),
    signOutEverywhere: session.signOutEverywhere.bind(session),
    switchTo: session.switchTo.bind(session),
    retry: session.retry.bind(session),
    setMe: session.setMe.bind(session),
  };
}
