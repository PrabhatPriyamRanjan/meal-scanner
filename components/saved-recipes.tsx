"use client";
import { useEffect, useState } from "react";
import { BookOpen, Trash2, Plus, ChevronRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { listRecipes, deleteRecipe, saveManualMeal, type SavedRecipe } from "@/lib/store";
import type { FoodMatch } from "@/lib/types";

export function SavedRecipes({ onAdded }: { onAdded?: () => void }) {
  const [items, setItems] = useState<SavedRecipe[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  async function refresh() { setItems(await listRecipes()); }
  useEffect(() => { refresh(); }, []);

  async function logRecipeAsMeal(r: SavedRecipe, servings: number = 1) {
    // Reconstruct FoodMatch-shaped rows from the stored ingredients so we can
    // reuse `saveManualMeal`. Per-serving fraction == servings/r.servings.
    const factor = servings / Math.max(1, r.servings);
    const items = r.ingredients.map((ing) => {
      const match: FoodMatch = {
        product_name: ing.name,
        brands: ing.brand,
        nutriscore_grade: null, nova_group: null,
        kcal_100g: ing.kcal_100g, proteins_100g: ing.proteins_100g,
        carbohydrates_100g: ing.carbohydrates_100g, sugars_100g: null,
        fat_100g: ing.fat_100g, sat_fat_100g: null, trans_fat_100g: null,
        fiber_100g: null, salt_100g: null, sodium_100g: null, cholesterol_100g: null,
        calcium_100g: null, iron_100g: null, magnesium_100g: null, potassium_100g: null,
        zinc_100g: null, vit_a_100g: null, vit_c_100g: null, vit_d_100g: null,
        vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
        source: (ing.source as any) || "off-parquet", matchScore: 1,
      };
      return { match, grams: ing.grams * factor };
    });
    await saveManualMeal({ title: r.name, items, recipeId: r.id, servings });
    onAdded?.();
  }

  if (items.length === 0) {
    return (
      <div className="text-sm text-ink-dim flex items-center gap-2">
        <BookOpen className="w-4 h-4" /> No saved recipes yet. Build one in <span className="text-brand-400">Search</span>, then hit <span className="pill text-[10px]">Save recipe</span>.
      </div>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {items.map((r) => (
        <li key={r.id} className="py-3">
          <div className="flex items-center gap-3">
            <button
              className="flex-1 text-left flex items-center gap-2 group"
              onClick={() => setOpen(open === r.id ? null : r.id)}
            >
              <ChevronRight className={`w-4 h-4 text-ink-faint transition-transform ${open === r.id ? "rotate-90" : ""}`} />
              <span className="text-sm">{r.name}</span>
              <span className="text-[10px] text-ink-faint">· {r.ingredients.length} ingr · {r.servings} serv</span>
            </button>
            <div className="text-xs tabular-nums text-ink-dim">
              {Math.round(r.perServing.kcal)} kcal/serv
            </div>
            <button className="btn-warm h-9 px-3 text-xs" onClick={() => logRecipeAsMeal(r, 1)}>
              <Plus className="w-3.5 h-3.5" /> Log 1 serv
            </button>
            <button className="btn-ghost h-9 w-9 px-0" onClick={async () => { await deleteRecipe(r.id); refresh(); }}>
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <AnimatePresence initial={false}>
            {open === r.id && (
              <motion.div
                key="d" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <ul className="text-xs text-ink-dim mt-2 ml-7 space-y-0.5">
                  {r.ingredients.map((ing, i) => (
                    <li key={i}>· {ing.name} — {Math.round(ing.grams)} g</li>
                  ))}
                </ul>
                <div className="text-[10px] text-ink-faint ml-7 mt-2 tabular-nums">
                  per serving: P {r.perServing.protein_g.toFixed(1)}g · C {r.perServing.carbs_g.toFixed(1)}g · F {r.perServing.fat_g.toFixed(1)}g
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </li>
      ))}
    </ul>
  );
}
