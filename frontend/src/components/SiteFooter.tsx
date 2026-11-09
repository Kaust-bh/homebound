import { Plane } from "lucide-react";
import Link from "next/link";
import { SITE_CONFIG } from "@/lib/config";

export function SiteFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={`border-t border-ink/10 py-7 text-xs dark:border-white/10 ${className}`}>
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-6 text-ink/75 sm:flex-row sm:items-center sm:justify-between lg:px-10 dark:text-dark-muted">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="flex items-center gap-2 font-semibold text-ink dark:text-dark-ink">
            <span className="grid h-6 w-6 place-items-center rounded-lg bg-forest text-lime">
              <Plane size={13} />
            </span>
            <span>homebound</span>
          </Link>
          <span className="hidden sm:inline text-ink/30 dark:text-white/20">·</span>
          <span className="text-ink/65 dark:text-dark-muted">{SITE_CONFIG.app.tagline}</span>
        </div>

        <nav className="flex flex-wrap items-center gap-4 font-medium text-ink/70 dark:text-dark-muted">
          <Link href="/upload" className="hover:text-forest dark:hover:text-lime">
            Upload
          </Link>
          <Link href="/timetable" className="hover:text-forest dark:hover:text-lime">
            Timetable
          </Link>
          <Link href="/planning" className="hover:text-forest dark:hover:text-lime">
            Planning
          </Link>
          <Link href="/settings" className="hover:text-forest dark:hover:text-lime">
            Settings
          </Link>
        </nav>

        <div className="flex items-center gap-1.5 text-ink/80 dark:text-dark-muted">
          <span>Built by</span>
          <a
            href={SITE_CONFIG.creator.portfolioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-forest underline decoration-forest/30 underline-offset-4 transition hover:decoration-forest dark:text-lime dark:decoration-lime/40 dark:hover:decoration-lime"
          >
            {SITE_CONFIG.creator.name}
          </a>
        </div>
      </div>
    </footer>
  );
}
