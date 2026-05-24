"use client";
// A thin landing-page wrapper around <FoodSearch>. We don't want the full
// recipe-builder surface here — just the typeahead, with a tiny "picked" toast
// so the user gets feedback that the autocomplete is wired to the database.
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { FoodSearch, type Suggestion } from "./food-search";

export function LandingSearch() {
  const [picked, setPicked] = useState<Suggestion | null>(null);

  return (
    <div className="space-y-3">
      <FoodSearch onPick={setPicked} placeholder="Search foods — try 'paneer', 'spicy curry', 'rice cooker meal'…" />
      {picked && (
        <div className="rounded-xl border border-brand-500/30 bg-brand-500/5 p-3 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-sm">
              <span className="text-ink-dim">Picked:</span> <span className="font-medium">{picked.name}</span>
            </div>
            <div className="text-xs text-ink-faint truncate">
              {picked.brand ? <>{picked.brand} · </> : null}
              {picked.kcal_100g != null ? <>{Math.round(picked.kcal_100g)} kcal</> : "no kcal"}
              {picked.proteins_100g != null && <> · P {Math.round(picked.proteins_100g)}g</>}
              {picked.carbohydrates_100g != null && <> · C {Math.round(picked.carbohydrates_100g)}g</>}
              {picked.fat_100g != null && <> · F {Math.round(picked.fat_100g)}g</>}
              <span className="text-ink-faint/70"> / 100 g</span>
            </div>
          </div>
          <Link href="/recipes" className="btn-ghost text-sm">
            Build a recipe <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
