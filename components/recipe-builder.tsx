"use client";
import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Trash2, Plus, BookmarkPlus, Check } from "lucide-react";
import { FoodSearch, type Suggestion } from "./food-search";
import { saveRecipe, saveManualMeal } from "@/lib/store";
import type { FoodMatch } from "@/lib/types";

type Row = Suggestion & { id: string; grams: number };

function rid() { return Math.random().toString(36).slice(2, 9); }

function suggestionToMatch(s: Suggestion): FoodMatch {
  return {
    product_name: s.name, brands: s.brand,
    nutriscore_grade: null, nova_group: null,
    kcal_100g: s.kcal_100g, proteins_100g: s.proteins_100g,
    carbohydrates_100g: s.carbohydrates_100g, sugars_100g: null,
    fat_100g: s.fat_100g, sat_fat_100g: null, trans_fat_100g: null,
    fiber_100g: null, salt_100g: null, sodium_100g: null, cholesterol_100g: null,
    calcium_100g: null, iron_100g: null, magnesium_100g: null, potassium_100g: null,
    zinc_100g: null, vit_a_100g: null, vit_c_100g: null, vit_d_100g: null,
    vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
    source: s.source, matchScore: 1,
  };
}

export function RecipeBuilder({ onLogged }: { onLogged?: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [name, setName] = useState("");
  const [servings, setServings] = useState(1);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [logged, setLogged] = useState(false);

  function add(s: Suggestion) {
    setRows((r) => [...r, { ...s, id: rid(), grams: 100 }]);
  }
  function setGrams(id: string, g: number) {
    setRows((r) => r.map((x) => (x.id === id ? { ...x, grams: Math.max(0, g) } : x)));
  }
  function remove(id: string) {
    setRows((r) => r.filter((x) => x.id !== id));
  }

  const totals = useMemo(() => {
    const t = { kcal: 0, p: 0, c: 0, f: 0 };
    for (const r of rows) {
      const f = r.grams / 100;
      t.kcal += (r.kcal_100g ?? 0) * f;
      t.p += (r.proteins_100g ?? 0) * f;
      t.c += (r.carbohydrates_100g ?? 0) * f;
      t.f += (r.fat_100g ?? 0) * f;
    }
    return t;
  }, [rows]);

  const perServ = useMemo(() => ({
    kcal: totals.kcal / Math.max(1, servings),
    protein_g: totals.p / Math.max(1, servings),
    carbs_g: totals.c / Math.max(1, servings),
    fat_g: totals.f / Math.max(1, servings),
  }), [totals, servings]);

  async function persist() {
    if (rows.length === 0) return;
    const r = await saveRecipe({
      name: name.trim() || `Recipe ${new Date().toLocaleDateString()}`,
      servings: Math.max(1, servings),
      ingredients: rows.map((row) => ({
        name: row.name, brand: row.brand, grams: row.grams,
        kcal_100g: row.kcal_100g, proteins_100g: row.proteins_100g,
        carbohydrates_100g: row.carbohydrates_100g, fat_100g: row.fat_100g,
        source: row.source,
      })),
      perServing: perServ,
    });
    setSavedId(r.id);
    setTimeout(() => setSavedId(null), 1800);
  }

  async function logToToday() {
    if (rows.length === 0) return;
    await saveManualMeal({
      title: name.trim() || "Recipe",
      items: rows.map((r) => ({ match: suggestionToMatch(r), grams: r.grams })),
      meal_kind: "lunch",
    });
    setLogged(true);
    setTimeout(() => setLogged(false), 1800);
    onLogged?.();
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 sm:p-5">
        <FoodSearch onPick={add} autoFocus />
        <div className="text-[11px] text-ink-faint mt-2">
          Tip: use ↑/↓ to navigate, Enter to add. Generic foods (no brand) are ranked first.
        </div>
      </div>

      <AnimatePresence initial={false}>
        {rows.length === 0 ? (
          <motion.div
            key="empty"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="card p-6 text-sm text-ink-dim text-center"
          >
            Search and add foods above. Each pick starts at 100 g — adjust per ingredient.
          </motion.div>
        ) : (
          <motion.div
            key="composed"
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="card p-5"
          >
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <input
                value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Recipe name (optional)"
                className="flex-1 min-w-[200px] h-9 rounded-lg bg-bg-soft border border-line px-3 text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-ink-dim">
                Servings
                <input
                  type="number" min={1} step={1} value={servings}
                  onChange={(e) => setServings(Math.max(1, Number(e.target.value || 1)))}
                  className="w-16 h-9 rounded-lg bg-bg-soft border border-line px-2 text-sm tabular-nums"
                />
              </label>
              <button onClick={persist} className="btn-ghost h-9 px-3 text-sm">
                {savedId ? <><Check className="w-4 h-4 text-brand-400" /> Saved</> : <><BookmarkPlus className="w-4 h-4" /> Save recipe</>}
              </button>
              <button onClick={logToToday} className="btn-warm h-9 px-3 text-sm">
                {logged ? <><Check className="w-4 h-4" /> Logged</> : <><Plus className="w-4 h-4" /> Log to today</>}
              </button>
            </div>
            <ul className="divide-y divide-line">
              {rows.map((r) => {
                const f = r.grams / 100;
                return (
                  <li key={r.id} className="py-3 flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-[180px]">
                      <div className="text-sm">{r.name}</div>
                      <div className="text-xs text-ink-faint truncate">
                        {r.brand ? `${r.brand} · ` : ""}
                        {Math.round((r.kcal_100g ?? 0) * f)} kcal
                        {" · "}P {((r.proteins_100g ?? 0) * f).toFixed(1)}g
                        {" · "}C {((r.carbohydrates_100g ?? 0) * f).toFixed(1)}g
                        {" · "}F {((r.fat_100g ?? 0) * f).toFixed(1)}g
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number" min={0} step={5} value={r.grams}
                        onChange={(e) => setGrams(r.id, Number(e.target.value || 0))}
                        className="w-20 h-9 rounded-lg bg-bg-soft border border-line px-2 text-sm tabular-nums"
                      />
                      <span className="text-xs text-ink-faint">g</span>
                      <button className="btn-ghost h-9 px-2" onClick={() => remove(r.id)}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm tabular-nums">
              <Tile label="Calories" v={`${Math.round(totals.kcal)} kcal`} sub={`${Math.round(perServ.kcal)} / serv`} accent="kcal" />
              <Tile label="Protein"  v={`${totals.p.toFixed(1)} g`}      sub={`${perServ.protein_g.toFixed(1)} / serv`} accent="prot" />
              <Tile label="Carbs"    v={`${totals.c.toFixed(1)} g`}      sub={`${perServ.carbs_g.toFixed(1)} / serv`} accent="carb" />
              <Tile label="Fat"      v={`${totals.f.toFixed(1)} g`}      sub={`${perServ.fat_g.toFixed(1)} / serv`} accent="fat" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Tile({ label, v, sub, accent }: { label: string; v: string; sub: string; accent: "kcal" | "prot" | "carb" | "fat" }) {
  const ring = {
    kcal: "border-kcal/30 bg-kcal/5",
    prot: "border-prot/30 bg-prot/5",
    carb: "border-carb/30 bg-carb/5",
    fat:  "border-fat/30 bg-fat/5",
  }[accent];
  return (
    <div className={`rounded-lg border ${ring} px-3 py-2`}>
      <div className="text-[11px] text-ink-faint">{label}</div>
      <div className="text-base">{v}</div>
      <div className="text-[10px] text-ink-faint tabular-nums">{sub}</div>
    </div>
  );
}
