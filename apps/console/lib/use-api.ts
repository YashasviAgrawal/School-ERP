"use client";
import * as React from "react";
import { api } from "./api";

type Query = Record<string, string | number | boolean | undefined | null>;
type Result<T> = { key: string | null; tick: number; data?: T; error?: unknown };

/**
 * Load one API answer for a page: data, error, loading, and reload() after
 * a change. The last answer stays on screen while a new one loads (a new
 * filter, a reload), and an answer that arrives late for an old request is
 * dropped. Pass null as the path to wait (e.g. for a route param).
 */
export function useApi<T>(path: string | null, query?: Query) {
  // the request as one string: a new path or query is a new request
  const key = path ? JSON.stringify([path, query ?? {}]) : null;
  const [tick, setTick] = React.useState(0);
  const [result, setResult] = React.useState<Result<T>>({ key: null, tick: -1 });

  React.useEffect(() => {
    if (!key) return;
    const [p, q] = JSON.parse(key) as [string, Query];
    let stale = false;
    api.request<T>(p, { query: q }).then(
      (data) => !stale && setResult({ key, tick, data }),
      (error: unknown) => !stale && setResult((r) => ({ key, tick, data: r.data, error })),
    );
    return () => {
      stale = true;
    };
  }, [key, tick]);

  const setData = React.useCallback((fn: T | ((prev: T | undefined) => T | undefined)) => {
    setResult((r) => ({ ...r, data: typeof fn === "function" ? (fn as (prev: T | undefined) => T | undefined)(r.data) : fn }));
  }, []);
  const reload = React.useCallback(() => setTick((t) => t + 1), []);

  return {
    data: result.data,
    error: result.key === key ? result.error : undefined,
    loading: key !== null && (result.key !== key || result.tick !== tick),
    reload,
    setData,
  };
}
