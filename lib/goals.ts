// Mifflin-St Jeor BMR + activity-multiplier TDEE → daily macro/water targets.
// Computed targets feel more accurate than the 2000-kcal default once the user
// fills in weight/height/age/sex; this module is the single source of truth.

import type { ActivityLevel, Settings } from "./store";

const ACTIVITY_MULT: Record<ActivityLevel, number> = {
  "sedentary": 1.2,
  "light": 1.375,
  "moderate": 1.55,
  "active": 1.725,
  "very-active": 1.9,
};

export const ACTIVITY_LEVELS: ActivityLevel[] = ["sedentary", "light", "moderate", "active", "very-active"];

export const ACTIVITY_LABEL: Record<ActivityLevel, string> = {
  "sedentary": "Sedentary (desk job, no exercise)",
  "light": "Light (1-3 workouts / wk)",
  "moderate": "Moderate (3-5 workouts / wk)",
  "active": "Active (6-7 workouts / wk)",
  "very-active": "Very active (training 2× / day)",
};

export function bmr(weightKg: number, heightCm: number, age: number, sex: "f" | "m" | "x"): number {
  // Mifflin-St Jeor. For sex="x" we use the average of male/female constants.
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (sex === "m") return base + 5;
  if (sex === "f") return base - 161;
  return base - 78; // midpoint
}

export function tdee(weightKg: number, heightCm: number, age: number, sex: "f" | "m" | "x", level: ActivityLevel): number {
  return bmr(weightKg, heightCm, age, sex) * ACTIVITY_MULT[level];
}

export type ComputedGoals = {
  kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number; water_ml: number;
};

// Given raw user metrics, derive a sensible daily goal set:
//   kcal = TDEE
//   protein = 1.6 g / kg (active person sweet-spot)
//   fat = 25% of kcal at 9 kcal/g
//   carbs = remaining kcal at 4 kcal/g
//   fiber = 14 g per 1000 kcal (USDA guideline)
//   water = 35 ml / kg
export function computeGoals(s: Settings, today = new Date()): ComputedGoals | null {
  const w = s.weightKg ?? 0;
  const h = s.heightCm ?? 0;
  const yr = s.birthYear ?? 0;
  const sex = (s.sex ?? "x") as "f" | "m" | "x";
  const lvl = s.activityLevel ?? "light";
  if (w <= 0 || h <= 0 || yr <= 1900 || yr > today.getFullYear()) return null;
  const age = today.getFullYear() - yr;
  const kcal = Math.round(tdee(w, h, age, sex, lvl));
  const protein_g = Math.round(w * 1.6);
  const fat_g = Math.round((kcal * 0.25) / 9);
  const carbs_g = Math.max(0, Math.round((kcal - protein_g * 4 - fat_g * 9) / 4));
  const fiber_g = Math.max(20, Math.round((kcal / 1000) * 14));
  const water_ml = Math.round(w * 35);
  return { kcal, protein_g, carbs_g, fat_g, fiber_g, water_ml };
}
