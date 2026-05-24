"use client";
import { useEffect, useMemo, useState } from "react";
import { getSettings, saveSettings, db, type Settings } from "@/lib/store";
import { computeGoals, ACTIVITY_LEVELS, ACTIVITY_LABEL } from "@/lib/goals";
import { Save, Trash2, Download, Calculator, Lock, Unlock } from "lucide-react";

const ALLERGENS = ["gluten", "milk", "eggs", "peanuts", "tree-nuts", "soy", "fish", "shellfish", "sesame"];
const DIETS: Settings["diet"][] = ["none", "vegan", "vegetarian", "halal", "kosher", "keto", "paleo"];
const REGIONS: Settings["region"][] = ["US", "EU", "UK", "IN", "OTHER"];
const FAST_PLANS = ["none", "12:12", "14:10", "16:8", "18:6", "20:4"] as const;

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => { getSettings().then(setS); }, []);

  async function patch(p: Partial<Settings>) {
    let next = await saveSettings(p);
    // If we're in "computed" mode and the change was a stat that affects BMR
    // (weight/height/sex/birth/activity), re-derive goals so the dashboard
    // stays in sync without a second click.
    const triggers: (keyof Settings)[] = ["weightKg", "heightCm", "birthYear", "sex", "activityLevel"];
    const triggered = triggers.some((k) => k in p);
    if (next.goalMode === "computed" && triggered) {
      const fresh = computeGoals(next);
      if (fresh) next = await saveSettings({ goals: fresh });
    }
    setS(next); setSavedAt(Date.now());
  }
  async function exportData() {
    if (!db) return;
    const meals = await db.meals.toArray();
    const water = await db.water.toArray();
    const blob = new Blob([JSON.stringify({ meals, water, settings: s }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `plateiq-export-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
  }
  async function wipeAll() {
    if (!db) return;
    if (!confirm("Delete ALL local meals and water logs? This can't be undone.")) return;
    await db.meals.clear(); await db.water.clear();
    alert("Wiped.");
  }

  const computed = useMemo(() => (s ? computeGoals(s) : null), [s]);

  async function applyComputed() {
    if (!computed) return;
    await patch({ goals: computed, goalMode: "computed" });
  }
  async function setManualMode() {
    await patch({ goalMode: "manual" });
  }

  if (!s) return <div className="text-ink-dim">Loading…</div>;

  const isComputedMode = s.goalMode === "computed";
  const computedMatchesActive = computed && (
    computed.kcal === s.goals.kcal &&
    computed.protein_g === s.goals.protein_g &&
    computed.carbs_g === s.goals.carbs_g &&
    computed.fat_g === s.goals.fat_g
  );

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl">Settings</h1>

      <section className="card p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-sm font-display flex items-center gap-2">
            Daily goals
            {isComputedMode
              ? <span className="pill-sage text-[10px]"><Lock className="w-3 h-3" /> auto</span>
              : <span className="pill text-[10px]"><Unlock className="w-3 h-3" /> manual</span>}
          </div>
          <div className="flex items-center gap-2">
            {computed && !computedMatchesActive && (
              <button className="btn-warm h-9 px-3 text-xs" onClick={applyComputed} title="Apply BMR-based targets">
                <Calculator className="w-3.5 h-3.5" /> Apply auto goals
              </button>
            )}
            {isComputedMode && (
              <button className="btn-ghost h-9 px-3 text-xs" onClick={setManualMode}>
                <Unlock className="w-3.5 h-3.5" /> Edit manually
              </button>
            )}
          </div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <NumField label="Calories (kcal)" value={s.goals.kcal} onChange={(v) => patch({ goals: { ...s.goals, kcal: v }, goalMode: "manual" })} />
          <NumField label="Protein (g)" value={s.goals.protein_g} onChange={(v) => patch({ goals: { ...s.goals, protein_g: v }, goalMode: "manual" })} />
          <NumField label="Carbs (g)" value={s.goals.carbs_g} onChange={(v) => patch({ goals: { ...s.goals, carbs_g: v }, goalMode: "manual" })} />
          <NumField label="Fat (g)" value={s.goals.fat_g} onChange={(v) => patch({ goals: { ...s.goals, fat_g: v }, goalMode: "manual" })} />
          <NumField label="Fiber (g)" value={s.goals.fiber_g} onChange={(v) => patch({ goals: { ...s.goals, fiber_g: v }, goalMode: "manual" })} />
          <NumField label="Water (ml)" value={s.goals.water_ml} onChange={(v) => patch({ goals: { ...s.goals, water_ml: v }, goalMode: "manual" })} />
        </div>
        {computed ? (
          <div className="rounded-lg border border-line bg-bg-soft px-3 py-2 text-xs text-ink-dim">
            <div className="flex items-center gap-2 mb-1">
              <Calculator className="w-3.5 h-3.5 text-brand-400" />
              <span className="text-ink">Suggested from your stats:</span>
            </div>
            <div className="tabular-nums">
              {computed.kcal} kcal · P {computed.protein_g}g · C {computed.carbs_g}g · F {computed.fat_g}g · Fiber {computed.fiber_g}g · Water {computed.water_ml} ml
            </div>
            <div className="text-ink-faint mt-1">Mifflin-St Jeor BMR × {ACTIVITY_LABEL[s.activityLevel ?? "light"].split(" ")[0].toLowerCase()} multiplier.</div>
          </div>
        ) : (
          <div className="text-[11px] text-ink-faint">Fill in weight, height, birth year, sex below to unlock auto-computed targets.</div>
        )}
      </section>

      <section className="card p-5 space-y-3">
        <div className="text-sm font-display">Region & units</div>
        <div className="flex flex-wrap gap-3">
          <Select label="Region" value={s.region} options={REGIONS} onChange={(v) => patch({ region: v as Settings["region"] })} />
          <Select label="Units" value={s.units} options={["metric", "imperial"]} onChange={(v) => patch({ units: v as Settings["units"] })} />
          <Select label="Diet" value={s.diet} options={DIETS} onChange={(v) => patch({ diet: v as Settings["diet"] })} />
          <label className="flex items-center gap-2 text-sm pt-6">
            <input type="checkbox" checked={s.diabetesMode} onChange={(e) => patch({ diabetesMode: e.target.checked })} />
            Diabetes-aware mode
          </label>
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="text-sm font-display">Allergens to flag</div>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = s.allergens.includes(a);
            return (
              <button key={a}
                onClick={() => patch({ allergens: on ? s.allergens.filter((x) => x !== a) : [...s.allergens, a] })}
                className={`pill ${on ? "bg-brand-500/20 border-brand-500/40 text-brand-400" : ""}`}>
                {a}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="text-sm font-display">Habits</div>
        <div className="grid sm:grid-cols-3 gap-3">
          <Select
            label="Fasting plan"
            value={s.fastingPlan ?? "none"}
            options={FAST_PLANS as unknown as string[]}
            onChange={(v) => patch({ fastingPlan: v as Settings["fastingPlan"] })}
          />
          <NumField
            label="Hydration interval (min)"
            value={s.hydrationIntervalMin ?? 90}
            onChange={(v) => patch({ hydrationIntervalMin: Math.max(15, v) })}
          />
          <label className="flex items-center gap-2 text-sm pt-6">
            <input type="checkbox" checked={!!s.hydrationRemindersOn}
              onChange={(e) => patch({ hydrationRemindersOn: e.target.checked })} />
            Hydration reminders
          </label>
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="text-sm font-display">About you</div>
        <div className="grid sm:grid-cols-4 gap-3">
          <NumField label="Weight (kg)" value={s.weightKg ?? 0} onChange={(v) => patch({ weightKg: v })} />
          <NumField label="Height (cm)" value={s.heightCm ?? 0} onChange={(v) => patch({ heightCm: v })} />
          <NumField label="Birth year" value={s.birthYear ?? 0} onChange={(v) => patch({ birthYear: v })} />
          <Select label="Sex" value={s.sex ?? "x"} options={["f","m","x"]} onChange={(v) => patch({ sex: v as Settings["sex"] })} />
          <Select
            label="Activity"
            value={s.activityLevel ?? "light"}
            options={ACTIVITY_LEVELS}
            renderOption={(o) => ACTIVITY_LABEL[o as keyof typeof ACTIVITY_LABEL]}
            onChange={(v) => patch({ activityLevel: v as Settings["activityLevel"] })}
          />
        </div>
        <p className="text-[11px] text-ink-faint">Used only locally to calibrate goal suggestions and the weight tracker.</p>
      </section>

      <section className="card p-5 space-y-3">
        <div className="text-sm font-display">Your data</div>
        <p className="text-sm text-ink-dim">All meal logs live on this device (IndexedDB). Cloud sync is opt-in and not enabled.</p>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={exportData}><Download className="w-4 h-4" /> Export JSON</button>
          <button className="btn-ghost text-bad" onClick={wipeAll}><Trash2 className="w-4 h-4" /> Wipe everything</button>
        </div>
      </section>

      {savedAt && <div className="text-xs text-brand-400 flex items-center gap-1"><Save className="w-3 h-3" /> Saved.</div>}
    </div>
  );
}

function NumField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="text-sm">
      <div className="label mb-1">{label}</div>
      <input type="number" value={value} onChange={(e) => onChange(Number(e.target.value || 0))}
             className="w-full h-10 rounded-lg bg-bg-soft border border-line px-3 tabular-nums" />
    </label>
  );
}
function Select({ label, value, options, onChange, renderOption }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; renderOption?: (o: string) => string }) {
  return (
    <label className="text-sm">
      <div className="label mb-1">{label}</div>
      <select value={value} onChange={(e) => onChange(e.target.value)}
              className="h-10 rounded-lg bg-bg-soft border border-line px-3">
        {options.map((o) => <option key={o} value={o}>{renderOption ? renderOption(o) : o}</option>)}
      </select>
    </label>
  );
}
