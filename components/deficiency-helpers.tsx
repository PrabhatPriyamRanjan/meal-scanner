"use client";
// "Smart fixes" panel — pairs the user's bottom-3 micronutrient deficiencies
// (last 7d) with concrete actions:
//   1) saved recipes that mention foods rich in that micro
//   2) curated DB-search terms that jump straight into /recipes?q=
// We deliberately keep this side-by-side with MicroWatch on the dashboard so
// "what's missing" and "how to fix it" sit next to each other.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Lightbulb, Search, Plus, ChevronRight } from "lucide-react";
import { mealsForRange, getSettings, listRecipes, saveManualMeal, type SavedRecipe } from "@/lib/store";
import { rdasFor, MICRO_META, type Micros, type Region } from "@/lib/rdas";
import { recipesRichIn, MICRO_FOOD_QUERIES, primaryQueryFor } from "@/lib/micro-suggest";
import type { NutrientTotals, FoodMatch } from "@/lib/types";

type DefRow = {
  key: keyof Micros;
  pct: number;
  label: string;
  icon: string;
};

export function DeficiencyHelpers({ onLogged }: { onLogged?: () => void }) {
  const [region, setRegion] = useState<Region>("US");
  const [totals, setTotals] = useState<NutrientTotals | null>(null);
  const [recipes, setRecipes] = useState<SavedRecipe[]>([]);

  useEffect(() => {
    let on = true;
    (async () => {
      const s = await getSettings();
      const meals = await mealsForRange(7);
      const t = meals.reduce<NutrientTotals>((a, m) => {
        for (const k in m.totals) (a as any)[k] += (m.totals as any)[k] || 0;
        return a;
      }, blankTotals());
      const rs = await listRecipes();
      if (!on) return;
      setRegion(s.region as Region);
      setTotals(t);
      setRecipes(rs);
    })();
    return () => { on = false; };
  }, []);

  const deficiencies: DefRow[] = useMemo(() => {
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
      const meta = MICRO_META[k];
      return { key: k, pct, label: meta.label, icon: meta.icon };
    }).sort((a, b) => a.pct - b.pct).slice(0, 3);
  }, [totals, region]);

  if (!totals) return null;

  // If the user is hitting all goals (worst is still ≥ 90%) we suppress the
  // panel — no point nagging when there's nothing to fix.
  const meaningful = deficiencies.filter((d) => d.pct < 90);
  if (meaningful.length === 0) return null;

  return (
    <div className="card p-5">
      <div className="font-display text-sm flex items-center gap-2 mb-3">
        <Lightbulb className="w-4 h-4 text-kcal" /> Smart fixes
        <span className="text-[10px] text-ink-faint font-normal">recipes &amp; foods to close the gap</span>
      </div>
      <ul className="space-y-3">
        {meaningful.map((d) => (
          <DefFixRow key={d.key} def={d} recipes={recipes} onLogged={onLogged} />
        ))}
      </ul>
    </div>
  );
}

function DefFixRow({ def, recipes, onLogged }: { def: DefRow; recipes: SavedRecipe[]; onLogged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<Array<{ name: string; brand: string | null; kcal_100g: number | null; proteins_100g: number | null; carbohydrates_100g: number | null; fat_100g: number | null; source: string }>>([]);
  const [picksBusy, setPicksBusy] = useState(false);
  const myRecipes = useMemo(() => recipesRichIn(def.key, recipes, 2), [def.key, recipes]);
  const queryTerms = MICRO_FOOD_QUERIES[def.key] ?? [];

  async function loadPicks() {
    if (picks.length > 0) return;
    setPicksBusy(true);
    try {
      const term = primaryQueryFor(def.key);
      const r = await fetch(`/api/suggest?q=${encodeURIComponent(term)}&limit=3`);
      const j = await r.json();
      if (j.ok) setPicks(j.items ?? []);
    } finally { setPicksBusy(false); }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) loadPicks();
  }

  async function logQuick(p: typeof picks[number], grams: number) {
    const match: FoodMatch = {
      product_name: p.name, brands: p.brand,
      nutriscore_grade: null, nova_group: null,
      kcal_100g: p.kcal_100g, proteins_100g: p.proteins_100g,
      carbohydrates_100g: p.carbohydrates_100g, sugars_100g: null,
      fat_100g: p.fat_100g, sat_fat_100g: null, trans_fat_100g: null,
      fiber_100g: null, salt_100g: null, sodium_100g: null, cholesterol_100g: null,
      calcium_100g: null, iron_100g: null, magnesium_100g: null, potassium_100g: null,
      zinc_100g: null, vit_a_100g: null, vit_c_100g: null, vit_d_100g: null,
      vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
      source: (p.source as any) || "off-parquet", matchScore: 0.7,
    };
    await saveManualMeal({ title: p.name, items: [{ match, grams }], meal_kind: "snack" });
    onLogged?.();
  }

  const pct = Math.round(def.pct);
  const accent = pct < 50 ? "text-bad" : pct < 75 ? "text-kcal" : "text-warn";

  return (
    <li className="rounded-xl border border-line bg-bg-soft overflow-hidden">
      <button onClick={toggle} className="w-full px-3 py-2 flex items-center gap-2 text-left">
        <span className="text-base">{def.icon}</span>
        <span className="text-sm">{def.label}</span>
        <span className={`text-xs tabular-nums ${accent}`}>{pct}% of goal</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="text-[10px] text-ink-faint">try: {queryTerms.slice(0,3).join(" · ")}</span>
          <ChevronRight className={`w-4 h-4 text-ink-faint transition-transform ${open ? "rotate-90" : ""}`} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="d" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="px-3 pb-3 pt-1 space-y-3">
              {myRecipes.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-ink-faint mb-1">From your recipes</div>
                  <ul className="space-y-1.5">
                    {myRecipes.map((r) => (
                      <li key={r.id} className="flex items-center gap-2 text-xs">
                        <span className="flex-1 truncate">{r.name}</span>
                        <span className="text-ink-faint tabular-nums">{Math.round(r.perServing.kcal)} kcal</span>
                        <Link href={`/recipes`} className="pill-sage text-[10px]">open</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div>
                <div className="text-[11px] uppercase tracking-wider text-ink-faint mb-1">Quick picks rich in {def.label.toLowerCase()}</div>
                {picksBusy && <div className="text-xs text-ink-faint">Loading…</div>}
                {!picksBusy && picks.length === 0 && <div className="text-xs text-ink-faint">No matches in your DB.</div>}
                <ul className="space-y-1.5">
                  {picks.map((p, i) => (
                    <li key={i} className="flex items-center gap-2 text-xs">
                      <div className="flex-1 min-w-0">
                        <div className="truncate">{p.name}</div>
                        <div className="text-[10px] text-ink-faint tabular-nums">
                          {Math.round(p.kcal_100g ?? 0)} kcal/100g
                        </div>
                      </div>
                      <button className="btn-warm h-7 px-2 text-[11px]" onClick={() => logQuick(p, 100)}>
                        <Plus className="w-3 h-3" /> 100g
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-2">
                  <Link href="/recipes" className="inline-flex items-center gap-1 text-[11px] text-brand-400 hover:underline">
                    <Search className="w-3 h-3" /> Search foods → page
                  </Link>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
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
