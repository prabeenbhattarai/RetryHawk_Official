"use client";

import { useEffect, useState } from "react";

// Who's signed in, for the public site and auth pages. One request per page load,
// shared by every component that asks. `undefined` while loading.

export type SessionInfo = { signedIn: boolean; name: string | null; googleEnabled: boolean };

let cached: Promise<SessionInfo> | null = null;

function load() {
  cached ??= fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => ({ signedIn: !!d?.signedIn, name: d?.user?.name ?? null, googleEnabled: !!d?.googleEnabled }))
    .catch(() => ({ signedIn: false, name: null, googleEnabled: false }));
  return cached;
}

export function useSession() {
  const [s, setS] = useState<SessionInfo | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    load().then((v) => alive && setS(v));
    return () => {
      alive = false;
    };
  }, []);
  return s;
}

export const initials = (name: string | null) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "Me";
