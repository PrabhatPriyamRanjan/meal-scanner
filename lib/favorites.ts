"use client";
// Compute the user's most-logged foods (last 14 days). Powers the QuickAdd bar.
import { mealsForRange } from "./store";
import type { FoodMatch } from "./types";

export type Favorite = {
  key: string;            // canonical lowercased name
  name: string;           // display name (last seen)
  brand: string | null;
  count: number;          // times logged
  avgGrams: number;       // mean grams per log
  match: FoodMatch | null; // latest match (so quick-add can replay it)
};

export async function topFavorites(limit = 6, days = 14): Promise<Favorite[]> {
  const meals = await mealsForRange(days);
  const map = new Map<string, Favorite>();
  for (const m of meals) {
    for (const it of m.items) {
      // Skip items that were never matched to the DB — quick-adding them
      // wouldn't carry nutrition info forward.
      if (!it.match) continue;
      const key = it.canonical_query?.toLowerCase().trim() || it.name.toLowerCase().trim();
      const cur = map.get(key);
      if (cur) {
        cur.count++;
        cur.avgGrams = (cur.avgGrams * (cur.count - 1) + (it.estimated_grams || 100)) / cur.count;
        cur.match = it.match; // keep latest
        cur.name = it.name;
      } else {
        map.set(key, {
          key, name: it.name, brand: it.match.brands,
          count: 1, avgGrams: it.estimated_grams || 100, match: it.match,
        });
      }
    }
  }
  const all = Array.from(map.values()).sort((a, b) => b.count - a.count);
  return all.slice(0, limit);
}
