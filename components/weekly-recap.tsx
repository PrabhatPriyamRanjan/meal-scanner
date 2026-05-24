"use client";
// Weekly AI recap. Aggregates the last 7 days of meals + water locally, ships
// only summary stats to /api/recap (no PII, no meal-by-meal details), caches
// the response in Dexie so we don't re-bill Gemini on every dashboard mount.
//
// Cache key is the ISO week — once a week is over, the recap freezes.

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Sparkles, Loader2, RefreshCw } from "lucide-react";
import { db, mealsForRange, notesForRange, todayKey } from "@/lib/store";
import type { WeeklyRecapRow } from "@/lib/store";

function isoWeek(d = new Date()): { id: string; start: string; end: string } {
  // Standard ISO week (Mon-Sun).
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((t.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  const id = `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
  // Compute Mon..Sun in local time
  const local = new Date(d);
  const ldow = local.getDay() || 7;
  const start = new Date(local); start.setDate(local.getDate() - (ldow - 1));
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return { id, start: todayKey(start), end: todayKey(end) };
}

export function WeeklyRecap() {
  const [row, setRow] = useState<WeeklyRecapRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function load(force = false) {
    if (!db) return;
    const wk = isoWeek();
    if (!force) {
      const cached = await db.recaps.get(wk.id);
      if (cached) { setRow(cached); return; }
    }
    setBusy(true); setErr(null);
    try {
      const meals = await mealsForRange(7);
      const drinks = await db.water.where("ts").above(Date.now() - 7 * 86400000).toArray();
      const notes = await notesForRange(7);
      const dayMap = new Map<string, number>();
      let kcal = 0, protein = 0, carbs = 0, fat = 0, fiber = 0, sodium = 0, satFat = 0;
      const moodCounts = new Map<string, number>();
      for (const m of meals) {
        kcal += m.totals.kcal; protein += m.totals.protein_g; carbs += m.totals.carbs_g;
        fat += m.totals.fat_g; fiber += m.totals.fiber_g; sodium += m.totals.sodium_mg;
        satFat += m.totals.sat_fat_g;
        dayMap.set(m.date, (dayMap.get(m.date) || 0) + 1);
        if (m.mood) moodCounts.set(m.mood, (moodCounts.get(m.mood) || 0) + 1);
      }
      const days = Math.max(1, dayMap.size);
      const stats = {
        daysLogged: dayMap.size,
        meals: meals.length,
        avgKcal: kcal / days,
        avgProtein: protein / days,
        avgCarbs: carbs / days,
        avgFat: fat / days,
        avgFiber: fiber / days,
        avgSodium: sodium / days,
        avgSatFat: satFat / days,
        waterMl: drinks.reduce((a, x) => a + x.ml, 0),
        topMeals: topNames(meals),
        moodCounts: Object.fromEntries(moodCounts),
        // Trim each note so we don't ship paragraphs of personal data — the
        // recap just needs vibes, not transcripts.
        dayNotes: notes
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((n) => ({ date: n.date, text: n.text.slice(0, 200) })),
      };
      const r = await fetch("/api/recap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stats }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "recap failed");
      const saved: WeeklyRecapRow = {
        id: wk.id, weekStart: wk.start, weekEnd: wk.end, generatedAt: Date.now(),
        summary: j.summary, highlights: j.highlights || [], fixes: j.fixes || [],
      };
      await db.recaps.put(saved);
      setRow(saved);
    } catch (e: any) {
      setErr(e?.message ?? "recap failed");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { load(false); }, []);

  if (!row && !busy && !err) {
    return (
      <div className="card p-5">
        <div className="font-display text-sm flex items-center gap-2 mb-2">
          <Sparkles className="w-4 h-4 text-brand-400" /> Weekly recap
        </div>
        <div className="text-sm text-ink-dim">Log a few meals first — the recap unlocks once you've got a week of data.</div>
      </div>
    );
  }

  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      <div className="flex items-center justify-between mb-3">
        <div className="font-display text-sm flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-brand-400" /> Weekly recap
          {row && <span className="text-[10px] text-ink-faint font-normal">{row.weekStart} → {row.weekEnd}</span>}
        </div>
        <button className="btn-ghost h-8 w-8 px-0" title="Refresh" onClick={() => load(true)} disabled={busy}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </div>
      {err && <div className="text-xs text-bad mb-2">{err}</div>}
      {row && (
        <>
          <p className="text-sm leading-relaxed">{row.summary}</p>
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            {row.highlights.length > 0 && (
              <div className="rounded-lg border border-brand-500/30 bg-brand-500/5 p-3">
                <div className="text-[11px] uppercase tracking-wider text-brand-400 mb-1">Highlights</div>
                <ul className="space-y-1 text-xs text-ink">
                  {row.highlights.map((h, i) => <li key={i}>· {h}</li>)}
                </ul>
              </div>
            )}
            {row.fixes.length > 0 && (
              <div className="rounded-lg border border-kcal/30 bg-kcal/5 p-3">
                <div className="text-[11px] uppercase tracking-wider text-kcal mb-1">Try next week</div>
                <ul className="space-y-1 text-xs text-ink">
                  {row.fixes.map((h, i) => <li key={i}>· {h}</li>)}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </motion.div>
  );
}

function topNames(meals: any[]): string[] {
  const c = new Map<string, number>();
  for (const m of meals) for (const it of m.items || []) {
    const n = it.name?.toLowerCase().trim();
    if (!n) continue;
    c.set(n, (c.get(n) || 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);
}
