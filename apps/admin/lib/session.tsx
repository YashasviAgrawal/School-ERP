"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Me, Permission } from "@erp/contracts";
import { ErrorReports, markActive } from "@erp/ui/shell";
import { api, onSession, renew, setAccessToken } from "./api";
import { drafts } from "./drafts-store";

/** `why: "idle"` when the panel signed the person out after a while without use */
type State = { status: "loading" } | { status: "signed_out"; why?: "idle" } | { status: "offline" } | { status: "signed_in"; me: Me };

type SessionValue = {
  state: State;
  me: Me | null;
  /** after a sign-in step returned tokens */
  signedIn: (r: { tokens: { accessToken: string }; me: Me }) => void;
  signOut: (opts?: { why?: "idle" }) => Promise<void>;
  /** reload the profile (after a change to one's own role, say) */
  reload: () => Promise<void>;
  can: (p: Permission) => boolean;
};

const Ctx = React.createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<State>({ status: "loading" });

  React.useEffect(() => {
    const off = onSession((me) => setState(me ? { status: "signed_in", me } : { status: "signed_out" }));
    renew()
      .then((me) => {
        if (!me) setState({ status: "signed_out" });
      })
      .catch(() => setState({ status: "offline" }));
    return off;
  }, []);

  const value = React.useMemo<SessionValue>(() => {
    const me = state.status === "signed_in" ? state.me : null;
    return {
      state,
      me,
      signedIn: (r) => {
        setAccessToken(r.tokens.accessToken);
        markActive("admin");
        setState({ status: "signed_in", me: r.me });
      },
      signOut: async (opts) => {
        await api.post("/auth/sign-out", {}).catch(() => undefined);
        setAccessToken(null);
        // signing out leaves nothing typed in this browser; an idle sign-out keeps it for the same person
        if (opts?.why !== "idle") await drafts.clear();
        setState({ status: "signed_out", why: opts?.why });
      },
      reload: async () => {
        const fresh = await api.get<Me>("/auth/me");
        setState({ status: "signed_in", me: fresh });
      },
      can: (p) => Boolean(me?.permissions[p]),
    };
  }, [state]);

  const me = value.me;
  return (
    <Ctx.Provider value={value}>
      {/* error reports carry the school and role of whoever is signed in, never their name */}
      <ErrorReports
        app="admin"
        dsn={process.env.NEXT_PUBLIC_SENTRY_DSN}
        release={process.env.NEXT_PUBLIC_APP_VERSION}
        who={me ? { schoolId: me.school.id, role: me.role.key ?? "custom" } : null}
      />
      {children}
    </Ctx.Provider>
  );
}

export function useSession() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

/** For pages inside the panel: sends people who aren't signed in to the sign-in page, then back. */
export function useRequireSession() {
  const s = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const why = s.state.status === "signed_out" ? s.state.why : undefined;
  React.useEffect(() => {
    if (s.state.status !== "signed_out") return;
    const q = new URLSearchParams();
    if (why) q.set("why", why);
    if (pathname && pathname !== "/") q.set("next", pathname);
    const query = q.toString();
    router.replace(`/sign-in${query ? `?${query}` : ""}`);
  }, [s.state.status, why, router, pathname]);
  return s;
}
