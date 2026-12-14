"use client";

import * as React from "react";

type PermissionsValue = { grants: Set<string>; modules: Set<string> };
const PermissionsContext = React.createContext<PermissionsValue>({ grants: new Set(), modules: new Set() });

/** Gives client components the signed-in person's permissions (menus, buttons). The server re-checks every action. */
export function PermissionsProvider({ grants, modules, children }: { grants: string[]; modules: string[]; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ grants: new Set(grants), modules: new Set(modules) }), [grants, modules]);
  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function useCan() {
  const { grants, modules } = React.useContext(PermissionsContext);
  return React.useCallback(
    (key: string, module?: string) => grants.has(key) && (!module || modules.has(module)),
    [grants, modules],
  );
}

/** Render children only when the person has any of the permissions. */
export function Can({ any, module, children, fallback = null }: { any: string | string[]; module?: string; children: React.ReactNode; fallback?: React.ReactNode }) {
  const can = useCan();
  const keys = Array.isArray(any) ? any : [any];
  return <>{keys.some((k) => can(k, module)) ? children : fallback}</>;
}
