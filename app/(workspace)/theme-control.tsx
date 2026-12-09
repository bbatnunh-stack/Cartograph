"use client";

import { useSyncExternalStore } from "react";

const THEMES = ["system", "light", "dark"] as const;

// The root element is the source of truth, so the control just watches it.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function selectTheme(theme: (typeof THEMES)[number]) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
}

export function ThemeControl() {
  const current = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme,
    () => "system",
  );

  return (
    <div role="group" aria-label="Theme" className="flex border border-border">
      {THEMES.map((theme) => (
        <button
          key={theme}
          type="button"
          aria-pressed={current === theme}
          onClick={() => selectTheme(theme)}
          className={`px-1.5 py-0.5 capitalize ${
            current === theme ? "bg-accent text-on-accent" : "text-text-muted"
          }`}
        >
          {theme}
        </button>
      ))}
    </div>
  );
}
