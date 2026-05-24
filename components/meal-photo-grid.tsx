"use client";
// Lightweight photo journal. Pulls the last 14 days of meals that have a
// thumbnail and renders a square grid with a kcal chip overlay. Click a tile
// to expand; we don't deep-link anywhere so it stays self-contained.

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Images, X } from "lucide-react";
import { mealsForRange, type StoredMeal } from "@/lib/store";

export function MealPhotoGrid() {
  const [meals, setMeals] = useState<StoredMeal[]>([]);
  const [open, setOpen] = useState<StoredMeal | null>(null);

  useEffect(() => {
    let on = true;
    (async () => {
      const m = await mealsForRange(14);
      if (!on) return;
      setMeals(m.filter((x) => !!x.imageDataUrl).reverse().slice(0, 24));
    })();
    return () => { on = false; };
  }, []);

  if (meals.length === 0) {
    return (
      <div className="card p-5">
        <div className="font-display text-sm flex items-center gap-2 mb-2">
          <Images className="w-4 h-4 text-brand-400" /> Photo journal
        </div>
        <div className="text-sm text-ink-dim">Snap meals from the Scan tab and they'll fill this grid.</div>
      </div>
    );
  }

  return (
    <div className="card p-5">
      <div className="font-display text-sm flex items-center gap-2 mb-3">
        <Images className="w-4 h-4 text-brand-400" /> Photo journal
        <span className="text-[10px] text-ink-faint font-normal">last 14 days</span>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
        {meals.map((m) => (
          <motion.button
            key={m.id}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setOpen(m)}
            className="relative aspect-square rounded-lg overflow-hidden border border-line bg-bg-soft group"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.imageDataUrl} alt="meal" className="w-full h-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 text-[10px] tabular-nums bg-gradient-to-t from-black/70 to-transparent text-ink">
              {Math.round(m.totals.kcal)} kcal
            </div>
          </motion.button>
        ))}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}
          >
            <motion.div
              initial={{ y: 12, opacity: 0, scale: 0.97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
              className="card p-4 max-w-md w-full"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs text-ink-dim">{open.date} · {open.meal_kind || "meal"}</div>
                <button className="btn-ghost h-8 w-8 px-0" onClick={() => setOpen(null)}><X className="w-4 h-4" /></button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={open.imageDataUrl} alt="meal" className="rounded-lg w-full max-h-[60vh] object-cover" />
              <div className="mt-3 text-xs text-ink-dim tabular-nums">
                {Math.round(open.totals.kcal)} kcal · P {Math.round(open.totals.protein_g)}g · C {Math.round(open.totals.carbs_g)}g · F {Math.round(open.totals.fat_g)}g
              </div>
              {open.items.length > 0 && (
                <ul className="mt-2 text-xs text-ink-dim space-y-0.5">
                  {open.items.slice(0, 6).map((it) => (
                    <li key={it.id}>· {it.name} <span className="text-ink-faint">— {Math.round(it.estimated_grams)} g</span></li>
                  ))}
                </ul>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
