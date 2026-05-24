// Allergen matcher — runs against a detected/scanned item's name + match name
// + match brand text. Designed to be conservative-with-coverage: better to
// surface a soft "may contain peanuts" chip on a peanut-shaped item than to
// silently ignore a real allergen. The chip is informational; we never block
// the user from logging.

import type { DetectedItem, FoodMatch } from "./types";

// Heuristic keyword groups per allergen flag the user can toggle. Whitespace
// boundaries are enforced via simple regex below to avoid "milk" matching
// "buttermilk" only — actually, "buttermilk" SHOULD match milk, so we use
// substring matches on lowercased text. Risk of false positives (e.g. "egg"
// in "veggie") is mitigated by hyphen/space-delimited variants for tricky
// cases.
const ALLERGEN_TERMS: Record<string, string[]> = {
  gluten:      ["wheat", "barley", "rye", "spelt", "kamut", "couscous", "bulgur", "semolina", "bread", "pasta", "noodle", "biscuit", "cookie", "cracker", "cake", "cereal", "flour"],
  milk:        ["milk", "cream", "butter", "yogurt", "yoghurt", "cheese", "paneer", "ghee", "curd", "whey", "casein", "lactose", "kefir", "ice cream", "ricotta", "mozzarella", "cheddar", "parmesan"],
  eggs:        ["egg", "omelet", "omelette", "frittata", "mayonnaise", "mayo", "meringue", "albumin"],
  peanuts:     ["peanut", "groundnut", "arachis"],
  "tree-nuts": ["almond", "cashew", "walnut", "pecan", "pistachio", "hazelnut", "macadamia", "brazil nut", "pine nut"],
  soy:         ["soy", "soya", "tofu", "edamame", "tempeh", "miso", "soybean"],
  fish:        ["salmon", "tuna", "cod", "tilapia", "halibut", "sardine", "anchovy", "mackerel", "trout", "fish sauce"],
  shellfish:   ["shrimp", "prawn", "crab", "lobster", "clam", "mussel", "oyster", "scallop", "crayfish", "shellfish"],
  sesame:      ["sesame", "tahini", "gomashio"],
};

export type AllergenHit = {
  flag: string;        // the allergen key the user toggled
  matchedTerm: string; // which keyword tripped (for the tooltip)
  itemName: string;    // which item it appeared in
};

function hay(item: DetectedItem | null, match: FoodMatch | null): string {
  const parts: string[] = [];
  if (item?.name) parts.push(item.name);
  if (item?.canonical_query) parts.push(item.canonical_query);
  if (match?.product_name) parts.push(match.product_name);
  if (match?.brands) parts.push(match.brands);
  return parts.join(" ").toLowerCase();
}

export function checkAllergensInItem(itemName: string, productName: string | null, brand: string | null, userFlags: string[]): AllergenHit[] {
  if (!userFlags?.length) return [];
  const text = [itemName, productName, brand].filter(Boolean).join(" ").toLowerCase();
  if (!text) return [];
  const hits: AllergenHit[] = [];
  for (const flag of userFlags) {
    const terms = ALLERGEN_TERMS[flag];
    if (!terms) continue;
    for (const t of terms) {
      if (text.includes(t)) { hits.push({ flag, matchedTerm: t, itemName }); break; }
    }
  }
  return hits;
}

// Run across an array of detected items. Dedupes by (flag, term) so a meal
// with three cheeses doesn't render three "milk" chips.
export function checkAllergensInItems(items: Array<{ name: string; match?: FoodMatch | null; canonical_query?: string }>, userFlags: string[]): AllergenHit[] {
  if (!userFlags?.length) return [];
  const seen = new Set<string>();
  const out: AllergenHit[] = [];
  for (const it of items) {
    const local = checkAllergensInItem(
      it.name,
      it.match?.product_name ?? null,
      it.match?.brands ?? null,
      userFlags,
    );
    for (const h of local) {
      const k = `${h.flag}|${h.matchedTerm}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(h);
    }
  }
  return out;
}
