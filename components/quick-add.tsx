"use client";
// Top frequently-logged foods (last 14d). One-tap log to today using the
// item's most-recent FoodMatch and the user's average grams.
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { topFavorites, type Favorite } from "@/lib/favorites";
import { saveManualMeal } from "@/lib/store";
import { Plus, Repeat } from "lucide-react";

const FOOD_EMOJI: Record<string, string> = {
  rice: "🍚", oat: "🥣", egg: "🥚", banana: "🍌", apple: "🍎", chicken: "🍗",
  bread: "🍞", coffee: "☕", milk: "🥛", paneer: "🧀", fish: "🐟", salad: "🥗",
  pizza: "🍕", burger: "🍔", noodle: "🍜", curry: "🍛", taco: "🌮", soup: "🍲",
  yogurt: "🥛", cheese: "🧀", potato: "🥔", carrot: "🥕", tomato: "🍅",
};
function emojiFor(name: string): string {
  const n = name.toLowerCase();
  for (const k of Object.keys(FOOD_EMOJI)) if (n.includes(k)) return FOOD_EMOJI[k];
  return "🍽️";
}

export function QuickAddBar({ onLogged }: { onLogged?: () => void }) {
  const [favs, setFavs] = useState<Favorite[]>([]);
  const [pulseId, setPulseId] = useState<string | null>(null);

  async function refresh() {
    const f = await topFavorites(6, 14);
    setFavs(f);
  }
  useEffect(() => { refresh(); }, []);

  async function quickLog(f: Favorite) {
    if (!f.match) return;
    setPulseId(f.key);
    await saveManualMeal({
      title: f.name,
      items: [{ match: f.match, grams: Math.max(20, Math.round(f.avgGrams)) }],
      meal_kind: "snack",
    });
    setTimeout(() => setPulseId(null), 700);
    onLogged?.();
    refresh();
  }

  if (favs.length === 0) {
    return (
      <div className="text-sm text-ink-dim">
        <Repeat className="inline w-4 h-4 mr-1" /> Log a few meals and your most-eaten foods will appear here for one-tap re-add.
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {favs.map((f) => (
        <motion.button
          key={f.key}
          whileTap={{ scale: 0.95 }}
          whileHover={{ y: -2 }}
          onClick={() => quickLog(f)}
          className={`group flex items-center gap-2 rounded-2xl border border-line bg-bg-soft hover:bg-bg-card px-3 py-2 transition-colors ${
            pulseId === f.key ? "ember-glow" : ""
          }`}
          title={`Logged ${f.count}× · avg ${Math.round(f.avgGrams)} g`}
        >
          <span className="text-xl leading-none">{emojiFor(f.name)}</span>
          <div className="text-left leading-tight">
            <div className="text-sm truncate max-w-[140px]">{f.name}</div>
            <div className="text-[10px] text-ink-faint">×{f.count} · {Math.round(f.avgGrams)} g</div>
          </div>
          <Plus className="w-4 h-4 text-ink-faint group-hover:text-brand-400" />
        </motion.button>
      ))}
    </div>
  );
}
