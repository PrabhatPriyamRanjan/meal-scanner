// Map a micronutrient deficiency to candidate foods that are *rich* in it.
// Used by the dashboard's "Smart fixes" panel to turn "you're low on iron"
// into actionable picks: a saved recipe of yours that contains it, plus a
// curated query you can run against the food DB.

import type { Micros } from "./rdas";
import type { SavedRecipe } from "./store";

// Curated lookup terms — short, generic, OFF-friendly. Order matters: the
// first term we'll surface as the primary suggestion query in the UI.
export const MICRO_FOOD_QUERIES: Record<keyof Micros, string[]> = {
  fiber_g:      ["lentils", "oats", "black beans", "chia seeds"],
  calcium_mg:   ["yogurt", "tofu", "sardines", "almonds"],
  iron_mg:      ["lentils", "spinach", "beef", "pumpkin seeds"],
  magnesium_mg: ["pumpkin seeds", "almonds", "spinach", "dark chocolate"],
  potassium_mg: ["banana", "potato", "white beans", "yogurt"],
  zinc_mg:      ["beef", "chickpeas", "pumpkin seeds", "cashews"],
  vit_a_ug:     ["sweet potato", "carrot", "spinach", "egg yolk"],
  vit_c_mg:     ["bell pepper", "kiwi", "orange", "strawberry"],
  vit_d_ug:     ["salmon", "egg yolk", "fortified milk"],
  vit_e_mg:     ["sunflower seeds", "almonds", "spinach"],
  vit_b6_mg:    ["chicken", "chickpeas", "banana", "salmon"],
  vit_b12_ug:   ["salmon", "beef", "eggs", "fortified cereals"],
  folate_ug:    ["lentils", "asparagus", "spinach", "avocado"],
};

// Per-100g threshold for calling a food "rich" in this micro. Conservative
// values picked so we don't classify a sprinkle of cheese as a calcium hero.
const RICH_PER_100G: Record<keyof Micros, number> = {
  fiber_g: 5,           // 5g/100g is "high fiber"
  calcium_mg: 150,      // 150mg/100g
  iron_mg: 2.5,         // 2.5mg/100g
  magnesium_mg: 60,
  potassium_mg: 400,
  zinc_mg: 2,
  vit_a_ug: 200,
  vit_c_mg: 20,
  vit_d_ug: 2,
  vit_e_mg: 3,
  vit_b6_mg: 0.3,
  vit_b12_ug: 0.5,
  folate_ug: 60,
};

// Recipe ingredients we store track only macros (kcal/protein/carbs/fat) — we
// don't have per-ingredient micros, so we can only fall back to *name-based*
// matching against the curated query terms when ranking saved recipes.
export function recipesRichIn(micro: keyof Micros, recipes: SavedRecipe[], limit = 2): SavedRecipe[] {
  const terms = MICRO_FOOD_QUERIES[micro] ?? [];
  if (!terms.length || !recipes.length) return [];
  const scored = recipes.map((r) => {
    const blob = (r.name + " " + r.ingredients.map((i) => i.name).join(" ")).toLowerCase();
    let hits = 0;
    for (const t of terms) if (blob.includes(t)) hits++;
    return { r, hits };
  });
  return scored.filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, limit).map((x) => x.r);
}

export function isRichIn(micro: keyof Micros, per100: number): boolean {
  return per100 >= (RICH_PER_100G[micro] ?? Infinity);
}

// Convenience: get the primary search query for a micro (used by the UI's
// "Find foods" link → /recipes?q=lentils).
export function primaryQueryFor(micro: keyof Micros): string {
  return MICRO_FOOD_QUERIES[micro]?.[0] ?? "";
}
