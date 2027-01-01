import Link from "next/link";
import { ArrowDownRight, ArrowRight, CalendarDays, CircleCheck, Clock3, ShieldCheck, Sparkles, UploadCloud } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

const steps = [
  {
    number: "01",
    tab: "Upload Tab",
    href: "/upload",
    cta: "Go to Upload",
    title: "Paste or upload your timetable",
    detail:
      "Copy our AI extraction prompt into ChatGPT, Gemini, or Claude and paste the CSV text straight in — or upload your MIT Manipal PDF, XLSX, or CSV file.",
  },
  {
    number: "02",
    tab: "Timetable Tab · Optional",
    href: "/timetable",
    cta: "Open Timetable",
    title: "Review your weekly grid if you want",
    detail:
      "Inspect your extracted classes on a visual weekly timetable, edit any session, or filter by Batch 1 / Batch 2 — or skip straight to Planning.",
  },
  {
    number: "03",
    tab: "Planning Tab",
    href: "/planning",
    cta: "Open Planning",
    title: "Find your best travel windows & flights",
    detail:
      "Compare top travel windows against the verified MIT Manipal Even Semester calendar, view missed classes in a weekly calendar, and search flights on Skyscanner.",
  },
];

export default function HomePage() {
  return (
    <main className="min-h-screen bg-paper text-ink transition-colors duration-200 dark:bg-dark-bg dark:text-dark-ink">
      <SiteHeader />

      <section id="top" className="mx-auto grid max-w-7xl items-center gap-14 px-6 pb-16 pt-10 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:pb-20 lg:pt-16">
        <div>
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-forest/15 bg-white/70 px-3.5 py-2 text-xs font-medium text-forest dark:border-forest/30 dark:bg-dark-surface/80 dark:text-lime">
            <span className="h-1.5 w-1.5 rounded-full bg-forest dark:bg-lime" /> MIT Manipal · Even Semester 2026–27
          </div>
          <h1 className="max-w-2xl text-6xl font-semibold leading-[.98] tracking-[-.06em] sm:text-7xl lg:text-[5.7rem]">
            Go home.<br /><span className="text-forest dark:text-lime">Miss less.</span>
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-8 text-ink/65 dark:text-dark-muted">
            Find the best travel dates to visit home while missing the fewest classes and labs. Start by adding your timetable — no signup or account required.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3.5">
            <Link
              id="get-started"
              href="/upload"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#d4eca4]"
            >
              <UploadCloud size={16} /> Upload your timetable <ArrowRight size={16} />
            </Link>
            <Link
              href="/planning"
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-white/80 px-5 py-3.5 text-sm font-semibold text-ink transition hover:border-forest hover:text-forest dark:border-white/15 dark:bg-dark-surface dark:text-dark-ink dark:hover:border-lime dark:hover:text-lime"
            >
              <Sparkles size={15} /> Open Planning
            </Link>
          </div>
          <div className="mt-14 flex items-center gap-3 text-xs font-medium text-ink/70 dark:text-dark-muted">
            <ShieldCheck size={16} className="text-forest dark:text-lime" /> Anonymous by design. Everything stays stored locally on your device.
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[510px]">
          <div className="absolute -right-4 -top-5 h-28 w-28 rounded-full bg-lime/50 blur-2xl dark:bg-lime/20" />
          <div className="relative rounded-[1.6rem] border border-ink/10 bg-white p-5 shadow-[0_24px_80px_-44px_rgba(25,53,39,.35)] sm:p-7 dark:border-white/10 dark:bg-dark-surface dark:shadow-none">
            <div className="flex items-start justify-between border-b border-ink/8 pb-5 dark:border-white/10">
              <div>
                <p className="text-xs font-medium uppercase tracking-[.14em] text-ink/70 dark:text-dark-muted">Your next good window</p>
                <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink dark:text-dark-ink">A long weekend, made easy</h2>
              </div>
              <span className="rounded-full bg-[#eef5de] px-3 py-1.5 text-xs font-semibold text-forest dark:bg-forest/50 dark:text-lime">Example</span>
            </div>
            <div className="mt-6 flex items-center gap-4 rounded-2xl bg-paper p-4 dark:bg-dark-subtle">
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-white text-forest shadow-sm dark:bg-dark-surface dark:text-lime">
                <CalendarDays size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink dark:text-dark-ink">Thu, 18/02/27 <span className="px-1 text-ink/70 dark:text-dark-muted">→</span> Mon, 22/02/27</p>
                <p className="mt-1 text-xs text-ink/70 dark:text-dark-muted">4 nights at home</p>
              </div>
              <ArrowDownRight size={18} className="text-forest dark:text-lime" />
            </div>
            <div className="mt-6 grid grid-cols-3 gap-3">
              {[{ value: "1", label: "class missed" }, { value: "0", label: "labs missed" }, { value: "Low", label: "study impact" }].map((item) => (
                <div key={item.label} className="rounded-xl border border-ink/8 p-3.5 dark:border-white/10 dark:bg-dark-subtle/60">
                  <p className="text-2xl font-semibold tracking-tight text-ink dark:text-dark-ink">{item.value}</p>
                  <p className="mt-1 text-[11px] text-ink/70 dark:text-dark-muted">{item.label}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 flex items-center gap-2 text-xs text-ink/70 dark:text-dark-muted">
              <CircleCheck size={15} className="text-forest dark:text-lime" /> Clear of major assessments
            </div>
            <div className="mt-6 border-t border-ink/8 pt-5 dark:border-white/10">
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="font-medium text-ink/65 dark:text-dark-muted">A week at a glance</span>
                <span className="text-ink/70 dark:text-dark-muted">February 2027</span>
              </div>
              <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] text-ink/70 dark:text-dark-muted">
                {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={`${d}${i}`} className="pb-1">{d}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 21 }, (_, i) => (
                  <span
                    key={i}
                    className={`grid aspect-square place-items-center rounded-lg text-[11px] ${
                      i >= 10 && i <= 14
                        ? "bg-forest text-white shadow-sm dark:bg-lime dark:text-forest font-semibold"
                        : i === 9 || i === 15
                        ? "bg-lime/60 text-ink dark:bg-forest/60 dark:text-lime"
                        : "text-ink/65 dark:text-dark-muted"
                    }`}
                  >
                    {i + 8}
                  </span>
                ))}
              </div>
            </div>
            <div className="absolute -bottom-5 -left-5 hidden items-center gap-3 rounded-2xl border border-ink/8 bg-white px-4 py-3 shadow-lg sm:flex dark:border-white/10 dark:bg-dark-surface">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f2ff] text-[#6558ac] dark:bg-[#2c2747] dark:text-[#a89bf0]">
                <Clock3 size={17} />
              </span>
              <span>
                <span className="block text-xs font-semibold text-ink dark:text-dark-ink">More time, less guesswork</span>
                <span className="mt-0.5 block text-[10px] text-ink/70 dark:text-dark-muted">Your calendar, considered.</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="border-y border-ink/8 bg-white/55 dark:border-white/10 dark:bg-dark-surface/40">
        <div className="mx-auto max-w-7xl px-6 py-20 lg:px-10 lg:py-24">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest dark:text-lime">Three simple steps</p>
              <h2 className="mt-4 text-4xl font-semibold tracking-[-.045em] sm:text-5xl text-ink dark:text-dark-ink">Home is worth planning for.</h2>
              <p className="mt-4 leading-7 text-ink/70 dark:text-dark-muted">
                Start in the Upload tab, optionally review your schedule in Timetable, and head to Planning for ranked windows and flights.
              </p>
            </div>
            <Link
              href="/upload"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#d4eca4]"
            >
              Start in Upload Tab <ArrowRight size={15} />
            </Link>
          </div>
          <div className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
            {steps.map((step) => (
              <article key={step.number} className="flex flex-col justify-between border-t border-ink/15 pt-5 dark:border-white/10">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold tracking-widest text-forest dark:text-lime">{step.number}</p>
                    <span className="rounded-full bg-forest/8 px-2.5 py-0.5 text-[11px] font-semibold text-forest dark:bg-lime/15 dark:text-lime">
                      {step.tab}
                    </span>
                  </div>
                  <h3 className="mt-5 text-xl font-semibold tracking-tight text-ink dark:text-dark-ink">{step.title}</h3>
                  <p className="mt-3 max-w-sm text-sm leading-6 text-ink/70 dark:text-dark-muted">{step.detail}</p>
                </div>
                <div className="mt-6">
                  <Link
                    href={step.href}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest transition hover:underline dark:text-lime"
                  >
                    {step.cta} <ArrowRight size={13} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="why-homebound" className="mx-auto grid max-w-7xl gap-12 px-6 py-20 lg:grid-cols-[.85fr_1.15fr] lg:px-10 lg:py-24">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest dark:text-lime">Designed around your real schedule</p>
          <h2 className="mt-4 text-4xl font-semibold tracking-[-.045em] text-ink dark:text-dark-ink">Every commitment counts.</h2>
          <p className="mt-4 max-w-md leading-7 text-ink/70 dark:text-dark-muted">Lectures are one part of the picture. Homebound considers the details that make your week yours.</p>
          <div className="mt-8">
            <Link
              href="/upload"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1b3b2e] dark:bg-lime dark:text-dark-bg dark:hover:bg-[#d4eca4]"
            >
              Upload your timetable now <ArrowRight size={15} />
            </Link>
          </div>
        </div>
        <div className="grid gap-px overflow-hidden rounded-2xl border border-ink/10 bg-ink/10 sm:grid-cols-2 dark:border-white/10 dark:bg-white/10">
          {[
            { icon: CalendarDays, title: "Classes & tutorials", detail: "See the individual sessions each window overlaps." },
            { icon: Clock3, title: "Labs & practicals", detail: "Give longer, harder-to-replace sessions their due (weighted 4x)." },
            { icon: CircleCheck, title: "Tests & deadlines", detail: "Keep exams and quizzes safely clear with 15x protection." },
            { icon: ShieldCheck, title: "Your say comes first", detail: "Review, edit, and verify imported sessions before anything is optimized." },
          ].map(({ icon: Icon, title, detail }) => (
            <div key={title} className="bg-paper p-6 sm:p-7 dark:bg-dark-surface">
              <Icon className="text-forest dark:text-lime" size={20} />
              <h3 className="mt-5 font-semibold text-ink dark:text-dark-ink">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-dark-muted">{detail}</p>
            </div>
          ))}
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
