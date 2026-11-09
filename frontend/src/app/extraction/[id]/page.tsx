"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Plane } from "lucide-react";
import Link from "next/link";

export default function ExtractionReviewPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/timetable");
  }, [router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-paper text-ink transition-colors dark:bg-dark-bg dark:text-dark-ink">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-forest text-lime shadow-xs">
          <Plane size={24} strokeWidth={2.2} />
        </span>
        <h1 className="text-xl font-bold tracking-tight">Timetable Review</h1>
        <p className="text-xs text-ink/70 dark:text-dark-muted">
          Redirecting to your visual timetable review…
        </p>
        <LoaderCircle className="animate-spin text-forest dark:text-lime" size={20} />
        <Link
          href="/timetable"
          className="mt-2 text-xs font-semibold text-forest underline dark:text-lime"
        >
          Click here to view your Timetable
        </Link>
      </div>
    </div>
  );
}
