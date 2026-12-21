"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { PlatformMe, PlatformRoleKey } from "@erp/contracts";
import { ErrorReports, markActive } from "@erp/ui/shell";
import { api, onSession, renew, setAccessToken } from "./api";

/** `why: "idle"` when the panel signed the person out after a while without use */
type State = { status: "loading" } | { status: "signed_out"; why?: "idle" } | { status: "offline" } | { status: "signed_in"; me: PlatformMe };

type SessionValue = {
  state: State;
  me: PlatformMe | null;
  signedIn: (r: { tokens: { accessToken: string }; me: PlatformMe }) => void;
  signOut: (opts?: { why?: "idle" }) => Promise<void>;
  reload: () => Promise<void>;
  /** true when the signed-in person holds one of these console roles (the API checks again on every call) */
  is: (...roles: PlatformRoleKey[]) => boolean;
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
        markActive("console");
        setState({ status: "signed_in", me: r.me });
      },
      signOut: async (opts) => {
        await api.post("/platform/auth/sign-out", {}).catch(() => undefined);
        setAccessToken(null);
        setState({ status: "signed_out", why: opts?.why });
      },
      reload: async () => {
        const fresh = await api.get<PlatformMe>("/platform/auth/me");
        setState({ status: "signed_in", me: fresh });
      },
      is: (...roles) => Boolean(me && roles.includes(me.role)),
    };
  }, [state]);

  const me = value.me;
  return (
    <Ctx.Provider value={value}>
      {/* platform staff are tagged by their console role, never their name */}
      <ErrorReports
        app="console"
        dsn={process.env.NEXT_PUBLIC_SENTRY_DSN}
        release={process.env.NEXT_PUBLIC_APP_VERSION}
        who={me ? { schoolId: null, role: `platform:${me.role}` } : null}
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

/** For pages inside the console: sends people who aren't signed in to the sign-in page, then back. */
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
