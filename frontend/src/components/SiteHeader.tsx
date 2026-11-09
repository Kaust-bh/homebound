"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileUp, Menu, Plane, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ThemeToggle } from "./ThemeToggle";
import { getActiveInstitution, InstitutionRecord } from "@/lib/db";

export function SiteHeader({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeInstitution, setActiveInstitution] = useState<InstitutionRecord | null>(null);

  async function loadInstitution() {
    try {
      const inst = await getActiveInstitution();
      setActiveInstitution(inst);
    } catch {
      // Fallback
    }
  }

  useEffect(() => {
    loadInstitution();

    const handleInstChange = () => {
      loadInstitution();
    };

    window.addEventListener("homebound_institution_changed", handleInstChange);
    return () => {
      window.removeEventListener("homebound_institution_changed", handleInstChange);
    };
  }, []);

  const navLinks = [
    { href: "/", label: "Home" },
    { href: "/upload", label: "Upload" },
    { href: "/timetable", label: "Timetable" },
    { href: "/planning", label: "Planning" },
    { href: "/settings", label: "Settings" },
  ];

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  }

  const isVerified = activeInstitution?.calendar_status === "verified";

  return (
    <header className={`border-b border-ink/8 bg-paper/80 backdrop-blur-md transition-colors dark:border-white/10 dark:bg-dark-bg/80 ${className}`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4 lg:px-10">
        {/* Brand & Institution Badge */}
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2.5 font-bold tracking-tight text-ink dark:text-dark-ink" aria-label="Homebound Home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest text-lime shadow-xs">
              <Plane size={18} strokeWidth={2.2} />
            </span>
            <span className="text-lg">homebound</span>
          </Link>

          {activeInstitution && (
            <Link
              href="/settings"
              className="hidden items-center gap-1.5 rounded-full border border-forest/15 bg-forest/5 px-2.5 py-1 text-[11px] font-semibold text-forest transition hover:bg-forest/10 dark:border-lime/20 dark:bg-lime/10 dark:text-lime sm:inline-flex"
              title="Current Institution (Click to change in Settings)"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isVerified ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span>{activeInstitution.short_name}</span>
            </Link>
          )}
        </div>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-7 text-sm font-medium md:flex" aria-label="Main navigation">
          {navLinks.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`transition-colors hover:text-forest dark:hover:text-lime ${
                  active
                    ? "font-semibold text-forest dark:text-lime"
                    : "text-ink/70 dark:text-dark-muted"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Desktop Actions */}
        <div className="hidden items-center gap-3 sm:flex">
          <ThemeToggle />
          <Link
            href="/upload"
            className="inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1b3f32] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#c8ed84]"
          >
            <FileUp size={14} /> Upload Schedule
          </Link>
        </div>

        {/* Mobile menu button and theme toggle */}
        <div className="flex items-center gap-2 sm:hidden">
          {activeInstitution && (
            <Link
              href="/settings"
              className="inline-flex items-center gap-1 rounded-full border border-forest/15 bg-forest/5 px-2 py-0.5 text-[10px] font-semibold text-forest dark:border-lime/20 dark:bg-lime/10 dark:text-lime"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isVerified ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span>{activeInstitution.short_name}</span>
            </Link>
          )}
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="rounded-xl p-2 text-ink/75 hover:bg-black/5 dark:text-dark-muted dark:hover:bg-white/5"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Nav dropdown */}
      {mobileMenuOpen && (
        <div className="border-t border-ink/8 px-6 py-4 sm:hidden dark:border-white/10 dark:bg-dark-surface">
          <nav className="flex flex-col gap-3 text-sm">
            {navLinks.map((link) => {
              const active = isActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-xl px-3 py-2 transition-colors ${
                    active
                      ? "bg-forest/10 font-bold text-forest dark:bg-lime/20 dark:text-lime"
                      : "text-ink/80 hover:bg-black/5 dark:text-dark-muted dark:hover:bg-white/5"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
            <div className="pt-2 border-t border-ink/8 dark:border-white/10">
              <Link
                href="/upload"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-xs font-semibold text-white shadow-xs dark:bg-lime dark:text-dark-bg"
              >
                <FileUp size={14} /> Upload Schedule
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
