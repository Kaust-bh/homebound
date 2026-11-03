import { ArrowDownRight, ArrowRight, CalendarDays, CircleCheck, Clock3, Plane, ShieldCheck } from "lucide-react";
import { AnonymousPlanner } from "@/components/AnonymousPlanner";

const steps = [
  { number: "01", title: "Bring your schedule", detail: "Upload your timetable and academic calendar. You review every detail before it counts." },
  { number: "02", title: "Set your kind of trip", detail: "Choose how long you want to be away and the dates that work for you." },
  { number: "03", title: "See the trade-offs", detail: "Compare the best windows by classes, labs and assessments you would miss." },
];

export default function HomePage() {
  return (
    <main>
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-6 lg:px-10">
        <a className="flex items-center gap-2.5 font-semibold tracking-tight" href="#top" aria-label="Homebound home">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest text-lime"><Plane size={18} strokeWidth={2.2} /></span>
          <span className="text-lg">homebound</span>
        </a>
        <nav className="hidden items-center gap-9 text-sm text-ink/65 md:flex" aria-label="Main navigation">
          <a className="transition hover:text-ink" href="#planner">Find best dates</a>
          <a className="transition hover:text-ink" href="#how-it-works">How it works</a>
          <a className="transition hover:text-ink" href="#why-homebound">Why Homebound</a>
          <a className="transition hover:text-ink" href="/login">Sign in</a>
        </nav>
        <a href="#planner" className="rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b3b2e]">Find best dates <ArrowRight className="ml-1 inline" size={15} /></a>
      </header>

      <section id="top" className="mx-auto grid max-w-7xl items-center gap-14 px-6 pb-16 pt-14 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:pb-20 lg:pt-20">
        <div>
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-forest/10 bg-white/70 px-3.5 py-2 text-xs font-medium text-forest"><span className="h-1.5 w-1.5 rounded-full bg-forest" /> Anonymous-first travel planning for MIT Manipal</div>
          <h1 className="max-w-2xl text-6xl font-semibold leading-[.98] tracking-[-.06em] sm:text-7xl lg:text-[5.7rem]">Go home.<br /><span className="text-forest">Miss less.</span></h1>
          <p className="mt-7 max-w-lg text-lg leading-8 text-ink/65">Find the best travel dates to visit home while missing the fewest classes and labs. No signup, account, or semester creation required.</p>
          <div className="mt-9 flex flex-wrap items-center gap-5">
            <a id="get-started" href="#planner" className="rounded-full bg-forest px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1b3b2e]">Find my best dates <ArrowRight className="ml-2 inline" size={16} /></a>
            <span className="text-sm text-ink/70">Built for MIT Manipal students.</span>
          </div>
          <div className="mt-14 flex items-center gap-3 text-xs font-medium text-ink/70"><ShieldCheck size={16} className="text-forest/70" /> Anonymous by design. Your schedule is never saved without your consent.</div>
        </div>

        <div className="relative mx-auto w-full max-w-[510px]">
          <div className="absolute -right-4 -top-5 h-28 w-28 rounded-full bg-lime/60 blur-2xl" />
          <div className="relative rounded-[1.6rem] border border-ink/10 bg-white p-5 shadow-[0_24px_80px_-44px_rgba(25,53,39,.35)] sm:p-7">
            <div className="flex items-start justify-between border-b border-ink/8 pb-5">
              <div><p className="text-xs font-medium uppercase tracking-[.14em] text-ink/70">Your next good window</p><h2 className="mt-2 text-xl font-semibold tracking-tight">A long weekend, made easy</h2></div>
              <span className="rounded-full bg-[#eef5de] px-3 py-1.5 text-xs font-semibold text-forest">Example</span>
            </div>
            <div className="mt-6 flex items-center gap-4 rounded-2xl bg-paper p-4">
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-white text-forest"><CalendarDays size={21} /></div>
              <div className="min-w-0 flex-1"><p className="font-semibold">Thu, Oct 17 <span className="px-1 text-ink/70">→</span> Mon, Oct 21</p><p className="mt-1 text-xs text-ink/70">4 nights at home</p></div>
              <ArrowDownRight size={18} className="text-forest" />
            </div>
            <div className="mt-6 grid grid-cols-3 gap-3">
              {[{ value: "1", label: "class missed" }, { value: "0", label: "labs missed" }, { value: "Low", label: "study impact" }].map((item) => <div key={item.label} className="rounded-xl border border-ink/8 p-3.5"><p className="text-2xl font-semibold tracking-tight">{item.value}</p><p className="mt-1 text-[11px] text-ink/70">{item.label}</p></div>)}
            </div>
            <div className="mt-6 flex items-center gap-2 text-xs text-ink/70"><CircleCheck size={15} className="text-forest" /> Clear of major assessments</div>
            <div className="mt-6 border-t border-ink/8 pt-5">
              <div className="mb-3 flex items-center justify-between text-xs"><span className="font-medium text-ink/65">A week at a glance</span><span className="text-ink/70">October</span></div>
              <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] text-ink/70">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={`${d}${i}`} className="pb-1">{d}</span>)}</div>
              <div className="grid grid-cols-7 gap-1.5">{Array.from({ length: 21 }, (_, i) => <span key={i} className={`grid aspect-square place-items-center rounded-lg text-[11px] ${i >= 9 && i <= 13 ? "bg-forest text-white" : i === 8 || i === 14 ? "bg-lime/60 text-ink" : "text-ink/65"}`}>{i + 7}</span>)}</div>
            </div>
            <div className="absolute -bottom-5 -left-5 hidden items-center gap-3 rounded-2xl border border-ink/8 bg-white px-4 py-3 shadow-lg sm:flex"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f2ff] text-[#6558ac]"><Clock3 size={17} /></span><span><span className="block text-xs font-semibold">More time, less guesswork</span><span className="mt-0.5 block text-[10px] text-ink/70">Your calendar, considered.</span></span></div>
          </div>
        </div>
      </section>

      {/* Core Anonymous Planner Section */}
      <section className="border-t border-ink/10 bg-paper py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-xl mx-auto mb-8">
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Anonymous-First Travel Planner</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">Plan your trip in seconds</h2>
            <p className="mt-2 text-sm text-ink/70">Loaded with the current MIT Manipal academic calendar. Drop your timetable and let Homebound find the best dates.</p>
          </div>
          <AnonymousPlanner />
        </div>
      </section>

      <section id="how-it-works" className="border-y border-ink/8 bg-white/55">
        <div className="mx-auto max-w-7xl px-6 py-20 lg:px-10 lg:py-24">
          <div className="max-w-xl"><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">A simpler way to plan</p><h2 className="mt-4 text-4xl font-semibold tracking-[-.045em] sm:text-5xl">Home is worth planning for.</h2><p className="mt-4 leading-7 text-ink/70">A clear view of the semester helps you make room for the people you miss.</p></div>
          <div className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">{steps.map((step) => <article key={step.number} className="border-t border-ink/15 pt-5"><p className="text-xs font-semibold tracking-widest text-forest">{step.number}</p><h3 className="mt-5 text-xl font-semibold tracking-tight">{step.title}</h3><p className="mt-3 max-w-sm text-sm leading-6 text-ink/70">{step.detail}</p></article>)}</div>
        </div>
      </section>

      <section id="why-homebound" className="mx-auto grid max-w-7xl gap-12 px-6 py-20 lg:grid-cols-[.85fr_1.15fr] lg:px-10 lg:py-24">
        <div><p className="text-xs font-semibold uppercase tracking-[.16em] text-forest">Designed around your real schedule</p><h2 className="mt-4 text-4xl font-semibold tracking-[-.045em]">Every commitment counts.</h2><p className="mt-4 max-w-md leading-7 text-ink/70">Lectures are one part of the picture. Homebound considers the details that make your week yours.</p></div>
        <div className="grid gap-px overflow-hidden rounded-2xl border border-ink/10 bg-ink/10 sm:grid-cols-2">{[{ icon: CalendarDays, title: "Classes & tutorials", detail: "See the individual sessions each window overlaps." }, { icon: Clock3, title: "Labs & practicals", detail: "Give longer, harder-to-replace sessions their due." }, { icon: CircleCheck, title: "Tests & deadlines", detail: "Keep assessments in view as you compare dates." }, { icon: ShieldCheck, title: "Your say comes first", detail: "Review and correct imported data before it is used." }].map(({ icon: Icon, title, detail }) => <div key={title} className="bg-paper p-6 sm:p-7"><Icon className="text-forest" size={20} /><h3 className="mt-5 font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-ink/70">{detail}</p></div>)}</div>
      </section>

      <footer className="border-t border-ink/10"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-7 text-xs text-ink/70 sm:flex-row sm:items-center sm:justify-between lg:px-10"><a href="#top" className="flex items-center gap-2 font-semibold text-ink"><span className="grid h-7 w-7 place-items-center rounded-lg bg-forest text-lime"><Plane size={14} /></span> homebound</a><span>Go home. Miss less.</span><span>Made for the moments that matter.</span></div></footer>
    </main>
  );
}
