// Reference Daily Allowances by region. Adult, non-pregnant defaults — kept
// deliberately conservative so the deficiency panel doesn't false-positive.
//
// Sources mixed by design: US (NIH ODS), EU (EFSA DRV), UK (SACN), IN (ICMR-NIN
// 2020). Where regions diverge significantly we pick the tighter number so the
// "low" warnings are calibrated to the strictest expert body.

export type Region = "US" | "EU" | "UK" | "IN" | "OTHER";

export type Micros = {
  fiber_g: number;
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

const RDAS: Record<Region, Micros> = {
  US: {
    fiber_g: 30, calcium_mg: 1000, iron_mg: 18, magnesium_mg: 400, potassium_mg: 3500,
    zinc_mg: 11, vit_a_ug: 900, vit_c_mg: 90, vit_d_ug: 20, vit_e_mg: 15,
    vit_b6_mg: 1.7, vit_b12_ug: 2.4, folate_ug: 400,
  },
  EU: {
    fiber_g: 25, calcium_mg: 950, iron_mg: 16, magnesium_mg: 375, potassium_mg: 3500,
    zinc_mg: 11, vit_a_ug: 800, vit_c_mg: 80, vit_d_ug: 15, vit_e_mg: 13,
    vit_b6_mg: 1.7, vit_b12_ug: 4.0, folate_ug: 330,
  },
  UK: {
    fiber_g: 30, calcium_mg: 700, iron_mg: 14.8, magnesium_mg: 300, potassium_mg: 3500,
    zinc_mg: 9.5, vit_a_ug: 700, vit_c_mg: 40, vit_d_ug: 10, vit_e_mg: 4,
    vit_b6_mg: 1.4, vit_b12_ug: 1.5, folate_ug: 200,
  },
  IN: {
    fiber_g: 40, calcium_mg: 1000, iron_mg: 19, magnesium_mg: 370, potassium_mg: 3500,
    zinc_mg: 17, vit_a_ug: 900, vit_c_mg: 80, vit_d_ug: 15, vit_e_mg: 10,
    vit_b6_mg: 1.6, vit_b12_ug: 2.2, folate_ug: 300,
  },
  OTHER: {
    fiber_g: 30, calcium_mg: 1000, iron_mg: 18, magnesium_mg: 400, potassium_mg: 3500,
    zinc_mg: 11, vit_a_ug: 800, vit_c_mg: 80, vit_d_ug: 15, vit_e_mg: 13,
    vit_b6_mg: 1.5, vit_b12_ug: 2.4, folate_ug: 400,
  },
};

export function rdasFor(region: Region): Micros {
  return RDAS[region] ?? RDAS.OTHER;
}

// Friendly labels + units used by the watch panel.
export const MICRO_META: Record<keyof Micros, { label: string; unit: string; icon: string }> = {
  fiber_g:      { label: "Fiber",      unit: "g",  icon: "🌾" },
  calcium_mg:   { label: "Calcium",    unit: "mg", icon: "🥛" },
  iron_mg:      { label: "Iron",       unit: "mg", icon: "🥩" },
  magnesium_mg: { label: "Magnesium",  unit: "mg", icon: "🥬" },
  potassium_mg: { label: "Potassium",  unit: "mg", icon: "🍌" },
  zinc_mg:      { label: "Zinc",       unit: "mg", icon: "🦪" },
  vit_a_ug:     { label: "Vitamin A",  unit: "µg", icon: "🥕" },
  vit_c_mg:     { label: "Vitamin C",  unit: "mg", icon: "🍊" },
  vit_d_ug:     { label: "Vitamin D",  unit: "µg", icon: "☀️" },
  vit_e_mg:     { label: "Vitamin E",  unit: "mg", icon: "🥜" },
  vit_b6_mg:    { label: "Vitamin B6", unit: "mg", icon: "🍗" },
  vit_b12_ug:   { label: "Vitamin B12", unit: "µg", icon: "🐟" },
  folate_ug:    { label: "Folate",     unit: "µg", icon: "🥦" },
};
