// Combine vision items × OFF nutrient matches → per-item totals + plate totals.
// Handles unit conversions and proper error propagation across uncertainty bands.

import type { DetectedItem, FoodMatch, NutrientTotals, Per100g } from "./types";

const ZERO: NutrientTotals = {
  kcal: 0, protein_g: 0, carbs_g: 0, sugar_g: 0, fat_g: 0, sat_fat_g: 0, trans_fat_g: 0,
  fiber_g: 0, sodium_mg: 0, cholesterol_mg: 0,
  calcium_mg: 0, iron_mg: 0, magnesium_mg: 0, potassium_mg: 0, zinc_mg: 0,
  vit_a_ug: 0, vit_c_mg: 0, vit_d_ug: 0, vit_e_mg: 0, vit_b6_mg: 0, vit_b12_ug: 0, folate_ug: 0,
};

// OFF stores most micros in GRAMS per 100g (per spec). Convert to mg/µg on the way out.
const G_TO_MG = 1000;
const G_TO_UG = 1_000_000;

export function totalsForItem(per100: Per100g, grams: number): NutrientTotals {
  const f = grams / 100;
  const v = (x: number | null) => (x == null ? 0 : x * f);
  return {
    kcal: v(per100.kcal_100g),
    protein_g: v(per100.proteins_100g),
    carbs_g: v(per100.carbohydrates_100g),
    sugar_g: v(per100.sugars_100g),
    fat_g: v(per100.fat_100g),
    sat_fat_g: v(per100.sat_fat_100g),
    trans_fat_g: v(per100.trans_fat_100g),
    fiber_g: v(per100.fiber_100g),
    sodium_mg: v(per100.sodium_100g) * G_TO_MG,
    cholesterol_mg: v(per100.cholesterol_100g) * G_TO_MG,
    calcium_mg: v(per100.calcium_100g) * G_TO_MG,
    iron_mg: v(per100.iron_100g) * G_TO_MG,
    magnesium_mg: v(per100.magnesium_100g) * G_TO_MG,
    potassium_mg: v(per100.potassium_100g) * G_TO_MG,
    zinc_mg: v(per100.zinc_100g) * G_TO_MG,
    vit_a_ug: v(per100.vit_a_100g) * G_TO_UG,
    vit_c_mg: v(per100.vit_c_100g) * G_TO_MG,
    vit_d_ug: v(per100.vit_d_100g) * G_TO_UG,
    vit_e_mg: v(per100.vit_e_100g) * G_TO_MG,
    vit_b6_mg: v(per100.vit_b6_100g) * G_TO_MG,
    vit_b12_ug: v(per100.vit_b12_100g) * G_TO_UG,
    folate_ug: v(per100.folates_100g) * G_TO_UG,
  };
}

export function addTotals(a: NutrientTotals, b: NutrientTotals): NutrientTotals {
  const out: any = {};
  for (const k of Object.keys(ZERO) as (keyof NutrientTotals)[]) out[k] = (a[k] ?? 0) + (b[k] ?? 0);
  return out;
}

export const zeroTotals = () => ({ ...ZERO });

// Tiny default for items where we have nothing — keeps math safe.
const NULL_PER100: Per100g = {
  kcal_100g: null, proteins_100g: null, carbohydrates_100g: null, sugars_100g: null,
  fat_100g: null, sat_fat_100g: null, trans_fat_100g: null, fiber_100g: null,
  salt_100g: null, sodium_100g: null, cholesterol_100g: null,
  calcium_100g: null, iron_100g: null, magnesium_100g: null, potassium_100g: null,
  zinc_100g: null, vit_a_100g: null, vit_c_100g: null, vit_d_100g: null,
  vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
};

export function composeItem(item: DetectedItem, match: FoodMatch | null): DetectedItem {
  const per100: Per100g = match ?? NULL_PER100;
  const flags = item.flags ?? [];
  if (!match) flags.push("off_miss");
  if (item.confidence < 0.55) flags.push("low_confidence");
  if ((item.visible_extras ?? []).length) flags.push("hidden_extra");
  return {
    ...item,
    match,
    totals: totalsForItem(per100, item.estimated_grams),
    flags,
  };
}

export function plateTotals(items: DetectedItem[]): { total: NutrientTotals; low: NutrientTotals; high: NutrientTotals } {
  let total = zeroTotals(), low = zeroTotals(), high = zeroTotals();
  for (const it of items) {
    const m = it.match ?? NULL_PER100;
    total = addTotals(total, totalsForItem(m, it.estimated_grams));
    low = addTotals(low, totalsForItem(m, it.estimated_grams_low));
    high = addTotals(high, totalsForItem(m, it.estimated_grams_high));
  }
  return { total, low, high };
}

const NS_RANK: Record<string, number> = { a: 1, b: 2, c: 3, d: 4, e: 5 };
const NS_INV: Record<number, string> = { 1: "A", 2: "B", 3: "C", 4: "D", 5: "E" };

export function aggregateQuality(items: DetectedItem[]) {
  const grades = items.map((i) => i.match?.nutriscore_grade?.toLowerCase()).filter(Boolean) as string[];
  const novas = items.map((i) => i.match?.nova_group).filter((n): n is number => typeof n === "number");
  let nutriscore_avg: string | null = null;
  if (grades.length) {
    const ranks = grades.map((g) => NS_RANK[g]).filter(Boolean);
    if (ranks.length) {
      const avg = Math.round(ranks.reduce((s, x) => s + x, 0) / ranks.length);
      nutriscore_avg = NS_INV[avg] ?? null;
    }
  }
  const nova_max = novas.length ? Math.max(...novas) : null;
  return { nutriscore_avg, nova_max, additives_total: null };
}
