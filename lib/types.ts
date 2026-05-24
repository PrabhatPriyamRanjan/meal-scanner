// Shared types across server + client.

export type Per100g = {
  kcal_100g: number | null;
  proteins_100g: number | null;
  carbohydrates_100g: number | null;
  sugars_100g: number | null;
  fat_100g: number | null;
  sat_fat_100g: number | null;
  trans_fat_100g: number | null;
  fiber_100g: number | null;
  salt_100g: number | null;
  sodium_100g: number | null;
  cholesterol_100g: number | null;

  calcium_100g: number | null;
  iron_100g: number | null;
  magnesium_100g: number | null;
  potassium_100g: number | null;
  zinc_100g: number | null;
  vit_a_100g: number | null;
  vit_c_100g: number | null;
  vit_d_100g: number | null;
  vit_e_100g: number | null;
  vit_b6_100g: number | null;
  vit_b12_100g: number | null;
  folates_100g: number | null;
};

export type FoodMatch = Per100g & {
  product_name: string;
  brands: string | null;
  nutriscore_grade: string | null;
  nova_group: number | null;
  source: "off-parquet" | "off-lite" | "off-supabase" | "gemini-estimate";
  matchScore: number; // 0..1
};

export type DetectedItem = {
  id: string;
  name: string;
  canonical_query: string;
  estimated_grams: number;
  estimated_grams_low: number;
  estimated_grams_high: number;
  preparation: string[];
  visible_extras: string[];
  confidence: number;
  bbox_norm?: [number, number, number, number];
  match?: FoodMatch | null;
  // computed totals (per item, for the estimated grams):
  totals?: NutrientTotals;
  flags?: string[]; // "low_confidence", "off_miss", "hidden_extra", etc.
};

export type NutrientTotals = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  sugar_g: number;
  fat_g: number;
  sat_fat_g: number;
  trans_fat_g: number;
  fiber_g: number;
  sodium_mg: number;
  cholesterol_mg: number;
  // micros (mg unless noted)
  calcium_mg: number;
  iron_mg: number;
  magnesium_mg: number;
  potassium_mg: number;
  zinc_mg: number;
  vit_a_ug: number;
  vit_c_mg: number;
  vit_d_ug: number;
  vit_e_mg: number;
  vit_b6_mg: number;
  vit_b12_ug: number;
  folate_ug: number;
};

export type AnalyzeResponse = {
  ok: true;
  imageHash: string;
  items: DetectedItem[];
  plate: {
    diameter_cm_estimate: number | null;
    lighting_quality: "good" | "ok" | "poor";
    occlusion_notes: string | null;
    overall_confidence: number;
    is_food: boolean;
    suspicious_extras: string[]; // hidden oils/sauces flagged by critique pass
  };
  totals: NutrientTotals;
  totalsLow: NutrientTotals;
  totalsHigh: NutrientTotals;
  quality: {
    nutriscore_avg: string | null;
    nova_max: number | null;
    additives_total: number | null;
  };
  warnings: string[];
  modelInfo: { primary: string; usedFallback: boolean; usedPro: boolean };
  lookup: {
    backend: "off-parquet" | "off-lite" | "off-supabase" | null;
    parquetHits: number;
    llmHits: number;
    misses: number;
    trace: Array<{ name: string; tried: string[]; source: string; score: number; cached: boolean }>;
  };
} | { ok: false; error: string };
