"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client.tsx";
import { readTheme, setTheme, subscribeTheme, type Theme } from "./theme";

const serverTheme = (): Theme => "night";

/**
 * Night and dawn. A button whose name says what it does next ("Switch to dawn theme"), so a
 * screen reader hears the action, not a state to decode. The icon is the theme you would get.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const t = useT();
  const next: Theme = theme === "night" ? "dawn" : "night";
  const name = t(next === "dawn" ? "Switch to dawn theme" : "Switch to night theme");
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      data-testid="theme-toggle"
      data-theme-now={theme}
      aria-label={name}
      title={name}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTheme(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
    >
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        {next === "dawn" ? (
          // Sun on the horizon: dawn.
          <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M5 13a5 5 0 0 1 10 0" />
            <path d="M2 16h16M10 4v2M4.3 7.3l1.4 1.4M15.7 7.3l-1.4 1.4" />
          </g>
        ) : (
          // A crescent: night.
          <path
            d="M14.5 12.8A6.5 6.5 0 0 1 7.2 5.5a6.5 6.5 0 1 0 7.3 7.3Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </button>
  );
}
