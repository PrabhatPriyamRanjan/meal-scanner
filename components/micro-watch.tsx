"use client";
// Rolling 7-day deficiency panel. Sums every micro across all logged meals
// in the window, divides by (RDA × 7), and surfaces the bottom-three so the
// user sees what's *consistently* missing rather than today's flukes.
//
// The dashboard already shows today's micros bar; this is the longer lens.

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { mealsForRange, getSettings } from "@/lib/store";
import { rdasFor, MICRO_META, type Micros, type Region } from "@/lib/rdas";
import type { NutrientTotals } from "@/lib/types";

type Row = { key: keyof Micros; pct: number; consumed: number; target: number; meta: typeof MICRO_META[keyof Micros] };

const NUTRIENT_FOOD_TIPS: Record<keyof Micros, string[]> = {
  fiber_g: ["beans", "oats", "lentils", "berries", "broccoli"],
  calcium_mg: ["yogurt", "tofu", "almonds", "sardines"],
  iron_mg: ["lentils", "spinach", "red meat", "pumpkin seeds"],
  magnesium_mg: ["pumpkin seeds", "spinach", "dark chocolate", "almonds"],
  potassium_mg: ["banana", "potato", "white beans", "yogurt"],
  zinc_mg: ["oysters", "beef", "chickpeas", "pumpkin seeds"],
  vit_a_ug: ["sweet potato", "carrot", "spinach", "egg yolk"],
  vit_c_mg: ["bell pepper", "kiwi", "orange", "strawberry"],
  vit_d_ug: ["salmon", "egg yolk", "fortified milk", "sun"],
  vit_e_mg: ["sunflower seeds", "almonds", "spinach"],
  vit_b6_mg: ["chicken", "chickpeas", "banana", "salmon"],
  vit_b12_ug: ["salmon", "beef", "eggs", "fortified cereals"],
  folate_ug: ["lentils", "asparagus", "spinach", "avocado"],
};

export function MicroWatch() {
  const [region, setRegion] = useState<Region>("US");
  const [totals, setTotals] = useState<NutrientTotals | null>(null);

  useEffect(() => {
    let on = true;
    (async () => {
      const s = await getSettings();
      const meals = await mealsForRange(7);
      const t = meals.reduce<NutrientTotals>((a, m) => {
        for (const k in m.totals) (a as any)[k] += (m.totals as any)[k] || 0;
        return a;
      }, blankTotals());
      if (on) { setRegion(s.region as Region); setTotals(t); }
    })();
    return () => { on = false; };
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!totals) return [];
    const rdas = rdasFor(region);
    const map: Array<[keyof Micros, number]> = [
      ["fiber_g", totals.fiber_g], ["calcium_mg", totals.calcium_mg],
      ["iron_mg", totals.iron_mg], ["magnesium_mg", totals.magnesium_mg],
      ["potassium_mg", totals.potassium_mg], ["zinc_mg", totals.zinc_mg],
      ["vit_a_ug", totals.vit_a_ug], ["vit_c_mg", totals.vit_c_mg],
      ["vit_d_ug", totals.vit_d_ug], ["vit_e_mg", totals.vit_e_mg],
      ["vit_b6_mg", totals.vit_b6_mg], ["vit_b12_ug", totals.vit_b12_ug],
      ["folate_ug", totals.folate_ug],
    ];
    return map.map(([k, consumed]) => {
      const target = rdas[k] * 7;
      const pct = target > 0 ? (consumed / target) * 100 : 0;
      return { key: k, pct, consumed, target, meta: MICRO_META[k] };
    }).sort((a, b) => a.pct - b.pct);
  }, [totals, region]);

  if (!totals) return null;

  const bottom = rows.slice(0, 3);
  const top = rows.slice(-2).reverse();

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="font-display text-sm flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-brand-400" /> Micronutrient watch
          <span className="text-[10px] text-ink-faint font-normal">last 7 days · {region}</span>
        </div>
      </div>

      {bottom.length === 0 ? (
        <div className="text-sm text-ink-dim">Log a few meals to see trends here.</div>
      ) : (
        <>
          <div className="text-xs text-ink-faint mb-2">You're running low on:</div>
          <ul className="space-y-2">
            {bottom.map((row) => (
              <MicroRow key={row.key} row={row} accent="low" />
            ))}
          </ul>
          {top.length > 0 && (
            <>
              <div className="text-xs text-ink-faint mt-4 mb-2">Hitting your goal on:</div>
              <ul className="space-y-2">
                {top.map((row) => <MicroRow key={row.key} row={row} accent="ok" />)}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

function MicroRow({ row, accent }: { row: Row; accent: "low" | "ok" }) {
  const pct = Math.min(100, row.pct);
  const bar = accent === "low" ? "bg-fat" : "bg-brand-500";
  const tips = NUTRIENT_FOOD_TIPS[row.key].slice(0, 3).join(" · ");
  return (
    <li className="text-xs">
      <div className="flex items-center gap-2">
        <span className="w-5 text-base leading-none">{row.meta.icon}</span>
        <span className="w-20 text-ink-dim">{row.meta.label}</span>
        <div className="flex-1 h-1.5 rounded-full bg-bg-chip border border-line overflow-hidden">
          <motion.div
            initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.7, ease: "easeOut" }}
            className={`h-full ${bar}`}
          />
        </div>
        <span className="w-14 text-right tabular-nums text-ink-faint">{Math.round(row.pct)}%</span>
      </div>
      {accent === "low" && (
        <div className="ml-7 mt-0.5 text-[10px] text-ink-faint">try: {tips}</div>
      )}
    </li>
  );
}

function blankTotals(): NutrientTotals {
  return {
    kcal:0,protein_g:0,carbs_g:0,sugar_g:0,fat_g:0,sat_fat_g:0,trans_fat_g:0,fiber_g:0,
    sodium_mg:0,cholesterol_mg:0,calcium_mg:0,iron_mg:0,magnesium_mg:0,potassium_mg:0,zinc_mg:0,
    vit_a_ug:0,vit_c_mg:0,vit_d_ug:0,vit_e_mg:0,vit_b6_mg:0,vit_b12_ug:0,folate_ug:0,
  };
}
