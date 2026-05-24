"use client";
// Inline allergen warning banner. Pulls user's flagged allergens from settings,
// runs the keyword matcher over a list of items, and renders a bad-tinted
// chip row above the "Log to today" button so the user has to actively click
// past it. Non-blocking — a warning, not a guard.

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { getSettings } from "@/lib/store";
import { checkAllergensInItems, type AllergenHit } from "@/lib/allergens";
import type { DetectedItem, FoodMatch } from "@/lib/types";

type ItemLike = { name: string; canonical_query?: string; match?: FoodMatch | null };

export function AllergenWarnings({ items }: { items: ItemLike[] }) {
  const [flags, setFlags] = useState<string[] | null>(null);
  useEffect(() => { getSettings().then((s) => setFlags(s.allergens ?? [])); }, []);
  const hits = useMemo<AllergenHit[]>(() => {
    if (!flags || flags.length === 0) return [];
    return checkAllergensInItems(items, flags);
  }, [items, flags]);
  if (!flags || flags.length === 0 || hits.length === 0) return null;

  // Group by flag for a tidier render.
  const byFlag = hits.reduce<Record<string, AllergenHit[]>>((acc, h) => {
    (acc[h.flag] ||= []).push(h); return acc;
  }, {});
  return (
    <div className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad space-y-1">
      <div className="flex items-center gap-2 font-medium">
        <ShieldAlert className="w-3.5 h-3.5" /> Allergen alert
      </div>
      <ul className="text-[11px] text-ink space-y-0.5">
        {Object.entries(byFlag).map(([flag, list]) => (
          <li key={flag}>
            <span className="capitalize text-bad">{flag.replace("-", " ")}</span>
            {" — found "}
            <span className="text-ink-dim">"{[...new Set(list.map((l) => l.matchedTerm))].join(", ")}"</span>
            <span className="text-ink-faint"> in {[...new Set(list.map((l) => l.itemName))].slice(0,2).join(", ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Tiny inline variant for barcode scanner detail card — single match.
export function AllergenWarningInline({ name, productName, brand }: { name: string; productName?: string | null; brand?: string | null }) {
  const [flags, setFlags] = useState<string[] | null>(null);
  useEffect(() => { getSettings().then((s) => setFlags(s.allergens ?? [])); }, []);
  const hits = useMemo<AllergenHit[]>(() => {
    if (!flags || flags.length === 0) return [];
    return checkAllergensInItems(
      [{ name, match: productName ? { product_name: productName, brands: brand ?? null } as any : null }],
      flags,
    );
  }, [name, productName, brand, flags]);
  if (!hits.length) return null;
  const flagsHit = [...new Set(hits.map((h) => h.flag))];
  return (
    <div className="flex items-center gap-1 text-[11px] text-bad">
      <AlertTriangle className="w-3 h-3" />
      Contains: {flagsHit.join(", ")}
    </div>
  );
}
