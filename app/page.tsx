import Link from "next/link";
import { Camera, Activity, Globe2, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { LandingSearch } from "@/components/landing-search";

export default function Landing() {
  return (
    <div className="space-y-12">
      <section className="relative overflow-hidden card p-10 sm:p-14 grid-bg">
        <div className="max-w-2xl">
          <div className="pill mb-4">
            <Sparkles className="w-3 h-3" /> AI vision · OpenFoodFacts · two-pass critique
          </div>
          <h1 className="font-display text-4xl sm:text-5xl leading-tight">
            Snap a meal. Get the most accurate nutrition <span className="text-brand-400">on the planet.</span>
          </h1>
          <p className="text-ink-dim mt-4 max-w-xl">
            Plate IQ is a meal scanner that thinks twice. Vision AI identifies every item, then a critique pass catches what it missed — hidden oils, sauces, and sugars that other apps just lie about.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/scan" className="btn-primary"><Camera className="w-4 h-4" /> Scan a meal</Link>
            <Link href="/dashboard" className="btn-ghost"><Activity className="w-4 h-4" /> See today</Link>
          </div>
        </div>
        <div className="absolute -right-24 -top-24 w-[480px] h-[480px] rounded-full bg-brand-500/15 blur-3xl pointer-events-none" />
      </section>

      <section className="card p-5 sm:p-6 relative z-20">
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <div>
            <div className="font-display text-lg">Search the food database</div>
            <div className="text-sm text-ink-dim">
              Type anything — exact names <span className="text-ink">or</span> what they mean. Try
              <span className="text-brand-400"> rice cooker meal</span>,
              <span className="text-brand-400"> fizzy drink</span>, or
              <span className="text-brand-400"> rajma</span>.
            </div>
          </div>
          <span className="pill text-[10px]">semantic + lexical · 12k generic foods + 2.2M branded</span>
        </div>
        <LandingSearch />
      </section>

      <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Feature title="Two-pass vision" icon={Zap}
          body="Detect → critique. Catches hidden oils, breading, dressings, and portion under-estimates that single-pass apps miss." />
        <Feature title="Real nutrient DB" icon={ShieldCheck}
          body="Built from OpenFoodFacts (3M+ products). Branded barcodes, generic foods, full macro + micro panel." />
        <Feature title="Edit anything" icon={Sparkles}
          body="Drag-adjust grams. Swap matches. Remove items. Numbers stay honest with confidence bands." />
        <Feature title="Local-first" icon={ShieldCheck}
          body="Your photos and logs stay on your device. Optional cloud sync. GDPR-friendly by default." />
        <Feature title="Goals + streaks" icon={Activity}
          body="Daily targets, weekly recap, micro deficiencies highlighted. Made to replace your three other apps." />
        <Feature title="Global, multi-region" icon={Globe2}
          body="Unit toggles, region-specific RDAs (US / EU / UK / IN), allergens, dietary modes. Internationalized." />
      </section>
    </div>
  );
}

function Feature({ title, body, icon: Icon }: { title: string; body: string; icon: any }) {
  return (
    <div className="card p-5">
      <div className="w-9 h-9 rounded-lg bg-brand-500/15 border border-brand-500/30 flex items-center justify-center mb-3">
        <Icon className="w-4 h-4 text-brand-400" />
      </div>
      <div className="font-display">{title}</div>
      <div className="text-sm text-ink-dim mt-1">{body}</div>
    </div>
  );
}
