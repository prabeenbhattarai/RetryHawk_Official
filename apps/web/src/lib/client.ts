"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Tiny fetch layer for the mock API. Swap the base URL for the real API later.
export class ApiError extends Error {
  constructor(message: string, public reason?: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(path, {
    ...init,
    method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data as { error?: string; reason?: string };
    throw new ApiError(d.error ?? `Request failed (${res.status})`, d.reason);
  }
  return data as T;
}

/** useApi: SWR-lite: load, refetch, local mutate. Keeps previous data while refetching. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(path);
      if (id === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  // "Reload data" (e.g. after new Stripe activity) refetches everything on screen.
  useEffect(() => {
    window.addEventListener(RELOAD_ALL, load);
    return () => window.removeEventListener(RELOAD_ALL, load);
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

const RELOAD_ALL = "retryhawk:reload-all";
/** Refetch every useApi currently mounted. */
export const reloadAllData = () => typeof window !== "undefined" && window.dispatchEvent(new Event(RELOAD_ALL));

/** Broadcast that server data changed so shell widgets (counts, ROI) refresh. */
export const notifyChange = () => typeof window !== "undefined" && window.dispatchEvent(new Event("retryhawk:changed"));

export function useOnChange(fn: () => void) {
  useEffect(() => {
    window.addEventListener("retryhawk:changed", fn);
    return () => window.removeEventListener("retryhawk:changed", fn);
  }, [fn]);
}
