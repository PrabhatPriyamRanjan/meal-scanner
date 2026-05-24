"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Droplet, Trash2 } from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { db, getSettings, mealsForDate, mealsForRange, todayKey, logWater, type StoredMeal, type Settings } from "@/lib/store";
import { computeStreak, milestoneFor, type StreakInfo } from "@/lib/streaks";
import { NutrientBar } from "@/components/nutrient-bar";
import { MacroRing } from "@/components/macro-ring";
import { StreakChip } from "@/components/streak-chip";
import { Confetti } from "@/components/confetti";
import { QuickAddBar } from "@/components/quick-add";
import { HydrationPrompt } from "@/components/hydration-prompt";
import { MicroWatch } from "@/components/micro-watch";
import { WeightTracker } from "@/components/weight-tracker";
import { WeeklyRecap } from "@/components/weekly-recap";
import { FastingTimer } from "@/components/fasting-timer";
import { MoodPill } from "@/components/mood-pill";
import { MealPhotoGrid } from "@/components/meal-photo-grid";
import { VoiceLog } from "@/components/voice-log";
import { DayNote } from "@/components/day-note";
import { DeficiencyHelpers } from "@/components/deficiency-helpers";

export default function Dashboard() {
  const [today, setToday] = useState<StoredMeal[]>([]);
  const [week, setWeek] = useState<StoredMeal[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [waterMl, setWaterMl] = useState(0);
  const [streak, setStreak] = useState<StreakInfo | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const lastStreakRef = useRef<number>(-1);

  async function refresh() {
    const s = await getSettings();
    setSettings(s);
    const t = await mealsForDate(todayKey());
    const w = await mealsForRange(7);
    setToday(t); setWeek(w);
    if (db) {
      const drinks = await db.water.where("date").equals(todayKey()).toArray();
      setWaterMl(drinks.reduce((a, x) => a + x.ml, 0));
    }
    const sk = await computeStreak(30);
    setStreak(sk);
    // Fire confetti on a fresh milestone — never replays.
    if (lastStreakRef.current >= 0 && sk.current > lastStreakRef.current) {
      const ms = milestoneFor(sk.current);
      if (ms) setCelebrate(ms);
    }
    lastStreakRef.current = sk.current;
  }
  useEffect(() => { refresh(); }, []);

  if (!settings) return <div className="text-ink-dim">Loading…</div>;

  const totals = today.reduce(
    (acc, m) => {
      acc.kcal += m.totals.kcal; acc.p += m.totals.protein_g;
      acc.c += m.totals.carbs_g; acc.f += m.totals.fat_g;
      acc.fiber += m.totals.fiber_g; acc.sodium += m.totals.sodium_mg;
      return acc;
    },
    { kcal: 0, p: 0, c: 0, f: 0, fiber: 0, sodium: 0 }
  );

  const days = lastNDays(7).map((d) => {
    const ms = week.filter((m) => m.date === d);
    const k = ms.reduce((a, m) => a + m.totals.kcal, 0);
    return { day: d.slice(5), kcal: Math.round(k) };
  });

  return (
    <div className="space-y-6">
      <Confetti trigger={celebrate} />
      {celebrate && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[70] card px-4 py-2 ember-glow text-sm bg-bg-card/90">
          🎉 {celebrate}
          <button onClick={() => setCelebrate(null)} className="ml-3 text-ink-faint hover:text-ink">×</button>
        </div>
      )}

      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl">Today</h1>
          <p className="text-ink-dim text-sm">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <VoiceLog onLogged={refresh} />
          <HydrationPrompt onLog={refresh} />
          <Link href="/scan" className="btn-primary"><Camera className="w-4 h-4" /> Scan a meal</Link>
        </div>
      </div>

      {streak && <StreakChip info={streak} />}

      <div className="card p-4">
        <div className="text-xs uppercase tracking-wider text-ink-faint mb-2">Quick add</div>
        <QuickAddBar onLogged={refresh} />
      </div>

      <div className="grid lg:grid-cols-[auto_1fr] gap-6">
        <div className="card p-5 plate-bg flex flex-col items-center">
          <MacroRing protein={totals.p} carbs={totals.c} fat={totals.f} goalKcal={settings.goals.kcal} />
          <div className="mt-4 text-xs text-ink-faint">
            {Math.round((totals.kcal / Math.max(1, settings.goals.kcal)) * 100)}% of {settings.goals.kcal} kcal goal
          </div>
        </div>
        <div className="card p-5">
          <div className="text-sm font-display mb-2">Targets</div>
          <NutrientBar label="Calories" value={totals.kcal} unit="kcal" target={settings.goals.kcal} icon="🔥" color="bg-kcal" />
          <NutrientBar label="Protein"  value={totals.p}    unit="g"    target={settings.goals.protein_g} icon="🍗" color="bg-prot" />
          <NutrientBar label="Carbs"    value={totals.c}    unit="g"    target={settings.goals.carbs_g}   icon="🌾" color="bg-carb" />
          <NutrientBar label="Fat"      value={totals.f}    unit="g"    target={settings.goals.fat_g}     icon="🥑" color="bg-fat" />
          <NutrientBar label="Fiber"    value={totals.fiber} unit="g"   target={settings.goals.fiber_g}   icon="🌿" color="bg-brand-500" />
          <NutrientBar label="Sodium"   value={totals.sodium} unit="mg" target={2300} icon="🧂" color="bg-fat" />
          <div className="pt-3 mt-3 border-t border-line">
            <div className="flex items-center justify-between">
              <div className="text-sm flex items-center gap-2"><Droplet className="w-4 h-4 text-water" /> Water</div>
              <div className="text-xs tabular-nums">{waterMl} / {settings.goals.water_ml} ml</div>
            </div>
            <div className="flex gap-2 mt-2">
              {[150, 250, 500].map((ml) => (
                <button key={ml} className="btn-ghost h-8 px-3 text-xs"
                        onClick={async () => { await logWater(ml); refresh(); }}>
                  +{ml} ml
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <FastingTimer />
        <WeightTracker />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <MicroWatch />
        <DeficiencyHelpers onLogged={refresh} />
      </div>

      <WeeklyRecap />

      <div className="card p-5">
        <div className="text-sm font-display mb-3">7-day energy</div>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <AreaChart data={days}>
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#5cb874" stopOpacity={0.6} />
                  <stop offset="100%" stopColor="#5cb874" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#2a2420" strokeDasharray="3 3" />
              <XAxis dataKey="day" stroke="#7a6a5d" fontSize={12} />
              <YAxis stroke="#7a6a5d" fontSize={12} />
              <Tooltip contentStyle={{ background: "#171310", border: "1px solid #2a2420", borderRadius: 8 }} />
              <Area type="monotone" dataKey="kcal" stroke="#5cb874" fill="url(#g)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <DayNote />

      <MealPhotoGrid />

      <div className="card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-display">Today's meals</div>
          <span className="pill">{today.length} logged</span>
        </div>
        {today.length === 0 ? (
          <div className="text-sm text-ink-dim">Nothing logged yet. <Link href="/scan" className="text-brand-400 underline">Scan one</Link> to get started.</div>
        ) : (
          <ul className="divide-y divide-line">
            {today.map((m) => (
              <li key={m.id} className="py-3 space-y-2">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-lg bg-bg-soft border border-line overflow-hidden shrink-0">
                    {m.imageDataUrl
                      /* eslint-disable-next-line @next/next/no-img-element */
                      ? <img src={m.imageDataUrl} alt="" className="w-full h-full object-cover" />
                      : <div className="w-full h-full flex items-center justify-center text-ink-faint text-lg">🍽️</div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{m.items.slice(0, 3).map((i) => i.name).join(", ")}{m.items.length > 3 ? "…" : ""}</div>
                    <div className="text-xs text-ink-faint capitalize">{m.meal_kind} · {new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
                  </div>
                  <div className="text-right text-xs tabular-nums shrink-0">
                    <div>{Math.round(m.totals.kcal)} kcal</div>
                    <div className="text-ink-faint">P{Math.round(m.totals.protein_g)} C{Math.round(m.totals.carbs_g)} F{Math.round(m.totals.fat_g)}</div>
                  </div>
                  <button title="Delete" className="btn-ghost h-8 px-2"
                          onClick={async () => { await db.meals.delete(m.id); refresh(); }}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <MoodPill meal={m} onChange={refresh} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function lastNDays(n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return out;
}
