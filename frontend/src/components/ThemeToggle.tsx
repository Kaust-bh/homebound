"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Smartphone, Sun } from "lucide-react";

export type Theme = "light" | "dark" | "system";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("system");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const stored = (localStorage.getItem("homebound-theme") as Theme) || "system";
    setTheme(stored);
    applyTheme(stored);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      const current = localStorage.getItem("homebound-theme") as Theme;
      if (!current || current === "system") {
        applyTheme("system");
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  function applyTheme(nextTheme: Theme) {
    const root = document.documentElement;
    if (nextTheme === "dark") {
      root.classList.add("dark");
    } else if (nextTheme === "light") {
      root.classList.remove("dark");
    } else {
      // system
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      if (prefersDark) {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
    }
  }

  function selectTheme(nextTheme: Theme) {
    setTheme(nextTheme);
    localStorage.setItem("homebound-theme", nextTheme);
    applyTheme(nextTheme);
  }

  if (!mounted) {
    return (
      <div className={`inline-flex items-center gap-1 rounded-full border border-ink/10 bg-white/70 p-1 text-xs opacity-0 ${className}`}>
        <span className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme switcher"
      className={`inline-flex items-center gap-0.5 rounded-full border border-ink/10 bg-white/80 p-0.5 text-xs shadow-sm backdrop-blur-sm dark:border-white/10 dark:bg-dark-surface/90 ${className}`}
    >
      <button
        type="button"
        aria-label="Light mode"
        aria-pressed={theme === "light"}
        onClick={() => selectTheme("light")}
        className={`grid h-7 w-7 place-items-center rounded-full transition ${
          theme === "light"
            ? "bg-forest text-white shadow-xs dark:bg-lime dark:text-dark-bg"
            : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
        }`}
        title="Light theme"
      >
        <Sun size={14} />
      </button>

      <button
        type="button"
        aria-label="System default theme"
        aria-pressed={theme === "system"}
        onClick={() => selectTheme("system")}
        className={`grid h-7 w-7 place-items-center rounded-full transition ${
          theme === "system"
            ? "bg-forest text-white shadow-xs dark:bg-lime dark:text-dark-bg"
            : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
        }`}
        title="Follow system setting"
      >
        <Smartphone size={14} className="md:hidden" />
        <Monitor size={14} className="hidden md:block" />
      </button>

      <button
        type="button"
        aria-label="Dark mode"
        aria-pressed={theme === "dark"}
        onClick={() => selectTheme("dark")}
        className={`grid h-7 w-7 place-items-center rounded-full transition ${
          theme === "dark"
            ? "bg-forest text-white shadow-xs dark:bg-lime dark:text-dark-bg"
            : "text-ink/70 hover:text-ink dark:text-dark-muted dark:hover:text-dark-ink"
        }`}
        title="Dark theme"
      >
        <Moon size={14} />
      </button>
    </div>
  );
}
