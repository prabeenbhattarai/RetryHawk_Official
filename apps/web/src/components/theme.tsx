"use client";

import { Moon, Sun } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";

export type Theme = "light" | "dark";
const KEY = "rh-theme";

/** Runs before first paint (inlined in <head>) so the page never flashes the wrong theme.
 *  First visit follows the device setting; after that the user's choice is remembered. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${KEY}');var d=t?t==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;var e=document.documentElement;e.classList.toggle('dark',d);e.style.colorScheme=d?'dark':'light';}catch(_){}})();`;

function apply(theme: Theme) {
  const el = document.documentElement;
  el.classList.toggle("dark", theme === "dark");
  el.style.colorScheme = theme;
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>("light");

  useEffect(() => {
    setThemeState(document.documentElement.classList.contains("dark") ? "dark" : "light");
    const on = (e: Event) => setThemeState((e as CustomEvent<Theme>).detail);
    window.addEventListener("rh-theme", on);
    return () => window.removeEventListener("rh-theme", on);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    localStorage.setItem(KEY, t);
    apply(t);
    setThemeState(t);
    window.dispatchEvent(new CustomEvent("rh-theme", { detail: t }));
  }, []);

  return { theme, setTheme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}

/** One button: shows a moon in light mode and a sun in dark mode. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className={cn(
        "relative grid size-9 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full border border-line bg-surface text-ink shadow-card transition hover:border-line-2",
        className,
      )}
    >
      <Sun className={cn("absolute size-4 transition duration-300", dark ? "rotate-0 opacity-100" : "-rotate-90 opacity-0")} />
      <Moon className={cn("absolute size-4 transition duration-300", dark ? "rotate-90 opacity-0" : "rotate-0 opacity-100")} />
    </button>
  );
}
