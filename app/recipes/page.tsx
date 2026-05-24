"use client";
import { useState } from "react";
import { Search, BookOpen } from "lucide-react";
import { RecipeBuilder } from "@/components/recipe-builder";
import { SavedRecipes } from "@/components/saved-recipes";

export default function RecipesPage() {
  const [bumpKey, setBumpKey] = useState(0);
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Search className="w-5 h-5 text-brand-400" />
        <h1 className="font-display text-2xl">Search foods</h1>
      </div>
      <p className="text-ink-dim text-sm">
        Type a food and pick from the OpenFoodFacts database. Add grams to compose a recipe — totals update live.
      </p>
      <RecipeBuilder onLogged={() => setBumpKey((k) => k + 1)} />

      <div className="card p-5">
        <div className="font-display text-sm flex items-center gap-2 mb-3">
          <BookOpen className="w-4 h-4 text-brand-400" /> Saved recipes
        </div>
        <SavedRecipes key={bumpKey} onAdded={() => setBumpKey((k) => k + 1)} />
      </div>
    </div>
  );
}
