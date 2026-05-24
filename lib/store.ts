"use client";
// Dexie-backed local-first store: meals, water, weights, recipes, mood, recap, prefs.
// Everything stays on-device by default. Cloud sync (Supabase) is a future feature.

import Dexie, { type Table } from "dexie";
import type { AnalyzeResponse, NutrientTotals, DetectedItem, FoodMatch } from "./types";

export type StoredMeal = {
  id: string;            // imageHash + timestamp
  ts: number;            // epoch ms
  date: string;          // yyyy-mm-dd local
  imageDataUrl?: string; // small thumbnail (optional)
  items: DetectedItem[];
  totals: NutrientTotals;
  totalsLow: NutrientTotals;
  totalsHigh: NutrientTotals;
  notes?: string;
  meal_kind?: "breakfast" | "lunch" | "dinner" | "snack" | "drink";
  mood?: MoodTag;        // user-tagged after eating
};

export type MoodTag = "energized" | "satisfied" | "neutral" | "sluggish" | "still-hungry";

export type StoredWater = { id?: number; ts: number; date: string; ml: number };

export type StoredWeight = { id?: number; ts: number; date: string; kg: number };

export type SavedRecipe = {
  id: string;
  name: string;
  createdAt: number;
  servings: number;       // total recipe makes N portions
  // Per-ingredient row, mirroring what RecipeBuilder collected.
  ingredients: Array<{
    name: string;
    brand: string | null;
    grams: number;
    kcal_100g: number | null;
    proteins_100g: number | null;
    carbohydrates_100g: number | null;
    fat_100g: number | null;
    source: string;
  }>;
  // Cached per-serving totals so dashboard doesn't recompute.
  perServing: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
};

export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "very-active";

export type Settings = {
  id: "me";
  units: "metric" | "imperial";
  region: "US" | "EU" | "UK" | "IN" | "OTHER";
  goals: {
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    water_ml: number;
  };
  allergens: string[];          // ['gluten','peanuts',...]
  diet: "none" | "vegan" | "vegetarian" | "halal" | "kosher" | "keto" | "paleo";
  diabetesMode: boolean;
  // Hydration reminders
  hydrationRemindersOn: boolean;
  hydrationIntervalMin: number;     // default 90
  hydrationLastPing?: number;       // epoch ms
  // Fasting window
  fastingPlan?: "none" | "12:12" | "14:10" | "16:8" | "18:6" | "20:4";
  fastingStartedAt?: number;        // epoch ms, when current fast started
  // Optional metadata
  weightKg?: number;                // current
  heightCm?: number;
  birthYear?: number;
  sex?: "f" | "m" | "x";
  // Goal calculator inputs
  activityLevel?: ActivityLevel;    // default "light"
  goalMode?: "manual" | "computed"; // when "computed", goals follow from BMR×TDEE
  // Streak freeze: how many weekly auto-skips the user has earned and used.
  // Key: ISO week (YYYY-Www). Value: number consumed in that week (max 1).
  streakFreezeWeeks?: Record<string, number>;
};

// Per-calendar-day free-text + (future) other day-scoped scraps.
export type DayNote = {
  date: string; // yyyy-mm-dd, primary key
  text: string;
  updatedAt: number;
};

export type WeeklyRecapRow = {
  id: string;          // weekId YYYY-Www
  weekStart: string;   // yyyy-mm-dd
  weekEnd: string;
  generatedAt: number;
  summary: string;     // markdown text
  highlights: string[];
  fixes: string[];
};

class PlateIQDB extends Dexie {
  meals!: Table<StoredMeal, string>;
  water!: Table<StoredWater, number>;
  weights!: Table<StoredWeight, number>;
  recipes!: Table<SavedRecipe, string>;
  recaps!: Table<WeeklyRecapRow, string>;
  settings!: Table<Settings, "me">;
  notes!: Table<DayNote, string>;
  constructor() {
    super("plateiq");
    // v1 — original schema.
    this.version(1).stores({
      meals: "id, ts, date, meal_kind",
      water: "++id, ts, date",
      settings: "id",
    });
    // v2 — adds weights / recipes / recaps; meals indices unchanged so existing
    // rows are preserved across the upgrade.
    this.version(2).stores({
      meals: "id, ts, date, meal_kind",
      water: "++id, ts, date",
      weights: "++id, ts, date",
      recipes: "id, createdAt",
      recaps: "id, generatedAt",
      settings: "id",
    });
    // v3 — adds notes table for per-day free-text journaling. Existing tables
    // unchanged so prior rows survive.
    this.version(3).stores({
      meals: "id, ts, date, meal_kind",
      water: "++id, ts, date",
      weights: "++id, ts, date",
      recipes: "id, createdAt",
      recaps: "id, generatedAt",
      settings: "id",
      notes: "date, updatedAt",
    });
  }
}

export const db = typeof window === "undefined" ? (null as any as PlateIQDB) : new PlateIQDB();

export const DEFAULT_SETTINGS: Settings = {
  id: "me",
  units: "metric",
  region: "US",
  goals: { kcal: 2000, protein_g: 110, carbs_g: 230, fat_g: 70, fiber_g: 30, water_ml: 2500 },
  allergens: [],
  diet: "none",
  diabetesMode: false,
  hydrationRemindersOn: false,
  hydrationIntervalMin: 90,
  fastingPlan: "none",
  activityLevel: "light",
  goalMode: "manual",
  streakFreezeWeeks: {},
};

export async function getSettings(): Promise<Settings> {
  if (!db) return DEFAULT_SETTINGS;
  const s = await db.settings.get("me");
  if (s) {
    // Backfill any keys missing from older settings rows.
    return { ...DEFAULT_SETTINGS, ...s };
  }
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function saveSettings(patch: Partial<Settings>) {
  const cur = await getSettings();
  const next = { ...cur, ...patch, goals: { ...cur.goals, ...(patch.goals ?? {}) } };
  await db.settings.put(next);
  return next;
}

export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

export async function saveMeal(resp: AnalyzeResponse, opts: { thumbDataUrl?: string; meal_kind?: StoredMeal["meal_kind"]; mood?: MoodTag } = {}) {
  if (!db || !resp.ok) return null;
  const ts = Date.now();
  const m: StoredMeal = {
    id: `${resp.imageHash}-${ts}`,
    ts, date: todayKey(),
    imageDataUrl: opts.thumbDataUrl,
    items: resp.items, totals: resp.totals,
    totalsLow: resp.totalsLow, totalsHigh: resp.totalsHigh,
    meal_kind: opts.meal_kind ?? guessMealKind(),
    mood: opts.mood,
  };
  await db.meals.put(m);
  return m;
}

// Save a "manual" meal — the user picked items from search/recipes/quick-add
// rather than scanning. We mint a synthetic id and reuse the StoredMeal shape.
export async function saveManualMeal(args: {
  title: string;
  items: Array<{ match: FoodMatch; grams: number }>;
  meal_kind?: StoredMeal["meal_kind"];
  recipeId?: string;
  servings?: number;
}) {
  if (!db) return null;
  const ts = Date.now();
  const detected: DetectedItem[] = args.items.map((row, i) => ({
    id: `m${ts}-${i}`,
    name: row.match.product_name,
    canonical_query: row.match.product_name,
    estimated_grams: row.grams,
    estimated_grams_low: row.grams,
    estimated_grams_high: row.grams,
    preparation: [],
    visible_extras: [],
    confidence: 1,
    match: row.match,
    totals: itemTotalsFromMatch(row.match, row.grams),
  }));
  const totals = sumTotals(detected.map((d) => d.totals!));
  const m: StoredMeal = {
    id: `manual-${ts}`,
    ts, date: todayKey(),
    items: detected,
    totals,
    totalsLow: totals,
    totalsHigh: totals,
    meal_kind: args.meal_kind ?? guessMealKind(),
    notes: args.recipeId ? `recipe:${args.recipeId}` : undefined,
  };
  await db.meals.put(m);
  return m;
}

function itemTotalsFromMatch(m: FoodMatch, grams: number): NutrientTotals {
  const f = grams / 100;
  const v = (x: number | null) => (x == null ? 0 : x * f);
  return {
    kcal: v(m.kcal_100g), protein_g: v(m.proteins_100g),
    carbs_g: v(m.carbohydrates_100g), sugar_g: v(m.sugars_100g),
    fat_g: v(m.fat_100g), sat_fat_g: v(m.sat_fat_100g),
    trans_fat_g: v(m.trans_fat_100g), fiber_g: v(m.fiber_100g),
    sodium_mg: v(m.sodium_100g) * 1000, cholesterol_mg: v(m.cholesterol_100g) * 1000,
    calcium_mg: v(m.calcium_100g) * 1000, iron_mg: v(m.iron_100g) * 1000,
    magnesium_mg: v(m.magnesium_100g) * 1000, potassium_mg: v(m.potassium_100g) * 1000,
    zinc_mg: v(m.zinc_100g) * 1000,
    vit_a_ug: v(m.vit_a_100g) * 1_000_000, vit_c_mg: v(m.vit_c_100g) * 1000,
    vit_d_ug: v(m.vit_d_100g) * 1_000_000, vit_e_mg: v(m.vit_e_100g) * 1000,
    vit_b6_mg: v(m.vit_b6_100g) * 1000, vit_b12_ug: v(m.vit_b12_100g) * 1_000_000,
    folate_ug: v(m.folates_100g) * 1_000_000,
  };
}
function sumTotals(rows: NutrientTotals[]): NutrientTotals {
  const a: NutrientTotals = {
    kcal:0,protein_g:0,carbs_g:0,sugar_g:0,fat_g:0,sat_fat_g:0,trans_fat_g:0,fiber_g:0,sodium_mg:0,cholesterol_mg:0,calcium_mg:0,iron_mg:0,magnesium_mg:0,potassium_mg:0,zinc_mg:0,vit_a_ug:0,vit_c_mg:0,vit_d_ug:0,vit_e_mg:0,vit_b6_mg:0,vit_b12_ug:0,folate_ug:0
  };
  for (const r of rows) for (const k in a) (a as any)[k] += (r as any)[k] || 0;
  return a;
}

function guessMealKind(): StoredMeal["meal_kind"] {
  const h = new Date().getHours();
  if (h < 10) return "breakfast";
  if (h < 15) return "lunch";
  if (h < 21) return "dinner";
  return "snack";
}

export async function mealsForDate(date: string): Promise<StoredMeal[]> {
  if (!db) return [];
  return db.meals.where("date").equals(date).sortBy("ts");
}

export async function mealsForRange(days: number): Promise<StoredMeal[]> {
  if (!db) return [];
  const start = Date.now() - days * 86400_000;
  return db.meals.where("ts").above(start).sortBy("ts");
}

export async function logWater(ml: number) {
  if (!db) return;
  await db.water.put({ ts: Date.now(), date: todayKey(), ml });
}

export async function logWeight(kg: number) {
  if (!db) return;
  // Replace today's reading if exists, else add new.
  const t = todayKey();
  const existing = await db.weights.where("date").equals(t).first();
  if (existing) await db.weights.update(existing.id!, { kg, ts: Date.now() });
  else await db.weights.put({ ts: Date.now(), date: t, kg });
  // Mirror onto settings so onboarding has it.
  await saveSettings({ weightKg: kg });
}

export async function weightsForRange(days: number): Promise<StoredWeight[]> {
  if (!db) return [];
  const start = Date.now() - days * 86400_000;
  return db.weights.where("ts").above(start).sortBy("ts");
}

export async function saveRecipe(r: Omit<SavedRecipe, "id" | "createdAt"> & { id?: string }): Promise<SavedRecipe> {
  const id = r.id ?? `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const row: SavedRecipe = { ...r, id, createdAt: Date.now() };
  if (db) await db.recipes.put(row);
  return row;
}
export async function listRecipes(): Promise<SavedRecipe[]> {
  if (!db) return [];
  return db.recipes.orderBy("createdAt").reverse().toArray();
}
export async function deleteRecipe(id: string) {
  if (!db) return;
  await db.recipes.delete(id);
}

export async function getNote(date: string): Promise<DayNote | null> {
  if (!db) return null;
  return (await db.notes.get(date)) ?? null;
}
export async function saveNote(date: string, text: string) {
  if (!db) return;
  const trimmed = text.trim();
  if (!trimmed) { await db.notes.delete(date); return; }
  await db.notes.put({ date, text: trimmed, updatedAt: Date.now() });
}
export async function notesForRange(days: number): Promise<DayNote[]> {
  if (!db) return [];
  const start = Date.now() - days * 86400_000;
  return db.notes.where("updatedAt").above(start).toArray();
}
