"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

// A thin bar across the top of the window from the moment an in-app link is
// clicked until the new page has rendered, so navigation never looks frozen.

export function NavProgress() {
  return (
    <Suspense>
      <Bar />
    </Suspense>
  );
}

function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [width, setWidth] = useState<number | null>(null); // null = hidden
  const timers = useRef<number[]>([]);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  // Start on clicks that will navigate inside the app.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      clear();
      setWidth(12);
      // Creep towards 85% while waiting; the last stretch happens when the page arrives.
      [[120, 35], [500, 55], [1200, 70], [2500, 80], [5000, 85]].forEach(([ms, w]) => timers.current.push(window.setTimeout(() => setWidth(w), ms)));
      timers.current.push(window.setTimeout(() => setWidth(null), 15_000)); // never stick around
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Finish when the new route has rendered.
  useEffect(() => {
    if (width === null) return;
    clear();
    setWidth(100);
    timers.current.push(window.setTimeout(() => setWidth(null), 250));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on route change
  }, [pathname, search]);

  if (width === null) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        className="h-full rounded-r-full bg-revive-2 shadow-[0_0_10px_rgba(169,220,63,.7)] transition-[width,opacity] duration-300 ease-out"
        style={{ width: `${width}%`, opacity: width === 100 ? 0 : 1, transitionDelay: width === 100 ? "0ms, 150ms" : undefined }}
      />
    </div>
  );
}
