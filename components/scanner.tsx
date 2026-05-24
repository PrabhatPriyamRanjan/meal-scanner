"use client";
import { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Camera, Upload, RefreshCw, Loader2, AlertTriangle, Sparkles, Trash2, Plus } from "lucide-react";
import { MacroRing } from "./macro-ring";
import { NutrientBar } from "./nutrient-bar";
import { AllergenWarnings } from "./allergen-warnings";
import { saveMeal } from "@/lib/store";
import { cn, fmtNum } from "@/lib/utils";
import { prepareImage, thumbnailFromDataUrl, type Prepared } from "@/lib/image-prep";
import type { AnalyzeResponse, DetectedItem, NutrientTotals } from "@/lib/types";

type Resp = Extract<AnalyzeResponse, { ok: true }>;

export function Scanner() {
  const [file, setFile] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [resp, setResp] = useState<Resp | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);

  async function loadFile(f: File) {
    setErr(null); setResp(null); setFile(f);
    setStage("Preparing image…");
    try {
      const p = await prepareImage(f);
      setPrepared(p);
      setPreviewUrl(p.dataUrl);
    } catch (e: any) {
      setErr(`Couldn't read image: ${e.message ?? e}`);
    } finally { setStage(""); }
  }

  async function analyze() {
    if (!prepared) return;
    setBusy(true); setErr(null); setStage("Detecting items…");
    try {
      const fd = new FormData();
      fd.append("image", prepared.blob, "meal.jpg");
      const r = await fetch("/api/analyze", { method: "POST", body: fd });
      const data: AnalyzeResponse = await r.json();
      if (!data.ok) throw new Error(data.error);
      setResp(data);
    } catch (e: any) { setErr(e.message ?? "Analysis failed."); }
    finally { setBusy(false); setStage(""); }
  }

  function adjustItem(idx: number, patch: Partial<DetectedItem>) {
    if (!resp) return;
    const items = resp.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
    setResp(recomputeTotals({ ...resp, items }));
  }
  function removeItem(idx: number) {
    if (!resp) return;
    const items = resp.items.filter((_, i) => i !== idx);
    setResp(recomputeTotals({ ...resp, items }));
  }
  async function logToToday() {
    if (!resp) return;
    const thumb = previewUrl ? await thumbnailFromDataUrl(previewUrl).catch(() => undefined) : undefined;
    await saveMeal(resp, { thumbDataUrl: thumb });
    location.href = "/dashboard";
  }

  return (
    <div className="grid lg:grid-cols-[420px_1fr] gap-6">
      <section className="card p-4 sm:p-5">
        <div className="aspect-[4/5] sm:aspect-square rounded-xl bg-bg-soft border border-line overflow-hidden relative flex items-center justify-center">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="meal" className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-6">
              <div className="w-14 h-14 mx-auto rounded-full bg-brand-500/15 border border-brand-500/30 flex items-center justify-center mb-3">
                <Camera className="w-6 h-6 text-brand-400" />
              </div>
              <div className="text-ink-dim text-sm">Snap a photo or upload one to begin.</div>
              <div className="text-ink-faint text-xs mt-1">JPEG / PNG / WebP up to 8 MB.</div>
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
              <div className="text-sm text-ink">{stage || "Analyzing…"}</div>
              <div className="text-xs text-ink-faint">Detect → Critique → Match → Compose</div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <button className="btn-ghost" onClick={() => fileInput.current?.click()}>
            <Upload className="w-4 h-4" /> Upload
          </button>
          <button className="btn-ghost" onClick={() => camInput.current?.click()}>
            <Camera className="w-4 h-4" /> Camera
          </button>
          <input ref={fileInput} type="file" accept="image/*" hidden
                 onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
          <input ref={camInput} type="file" accept="image/*" capture="environment" hidden
                 onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
          <button disabled={!prepared || busy} onClick={analyze}
                  className="btn-primary col-span-2">
            <Sparkles className="w-4 h-4" />
            {busy ? "Analyzing…" : "Analyze plate"}
          </button>
          {prepared && !busy && (
            <div className="col-span-2 text-[11px] text-ink-faint text-center">
              {prepared.width}×{prepared.height} · {(prepared.outBytes / 1024).toFixed(0)} KB
              {prepared.origBytes > prepared.outBytes && (
                <> · saved {Math.round((1 - prepared.outBytes / prepared.origBytes) * 100)}%</>
              )}
            </div>
          )}
        </div>
        {err && (
          <div className="mt-3 text-xs text-bad flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5" /> {err}
          </div>
        )}
      </section>

      <section className="min-h-[320px]">
        {!resp && !busy && <EmptyHelp />}
        <AnimatePresence mode="wait">
          {resp && resp.plate.is_food && (
            <motion.div key="result" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <ResultPanel resp={resp} adjustItem={adjustItem} removeItem={removeItem} logToToday={logToToday} />
            </motion.div>
          )}
          {resp && !resp.plate.is_food && (
            <div className="card p-6 text-center">
              <div className="text-lg font-display">No food detected</div>
              <div className="text-ink-dim mt-1">Try a clearer, top-down photo with the food well-lit.</div>
            </div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}

function EmptyHelp() {
  const tips = [
    "Top-down shot beats angled — easier to estimate portions.",
    "Include a fork, spoon, or coin for size reference.",
    "Hidden sauces? Mention them after — the AI checks too.",
    "Bright, even light. Avoid harsh shadows.",
  ];
  return (
    <div className="card p-6">
      <div className="text-lg font-display mb-2">Tips for an accurate read</div>
      <ul className="space-y-2">
        {tips.map((t, i) => (
          <li key={i} className="flex items-start gap-2 text-sm text-ink-dim">
            <span className="mt-1 w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0" />{t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultPanel({
  resp, adjustItem, removeItem, logToToday,
}: { resp: Resp; adjustItem: (i: number, p: Partial<DetectedItem>) => void; removeItem: (i: number) => void; logToToday: () => void }) {
  const t = resp.totals; const lo = resp.totalsLow; const hi = resp.totalsHigh;
  return (
    <div className="space-y-4">
      <div className="card p-5 grid sm:grid-cols-[auto_1fr] gap-6 items-center">
        <MacroRing protein={t.protein_g} carbs={t.carbs_g} fat={t.fat_g} />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pill"><span className="w-1.5 h-1.5 rounded-full bg-brand-500" /> Protein {Math.round(t.protein_g)}g</span>
            <span className="pill"><span className="w-1.5 h-1.5 rounded-full bg-sky-400" /> Carbs {Math.round(t.carbs_g)}g</span>
            <span className="pill"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Fat {Math.round(t.fat_g)}g</span>
          </div>
          <div className="text-sm text-ink-dim">
            Range:&nbsp;
            <span className="tabular-nums">{Math.round(lo.kcal)}</span>–
            <span className="tabular-nums">{Math.round(hi.kcal)}</span> kcal
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {resp.quality.nutriscore_avg && <span className="pill">NutriScore: {resp.quality.nutriscore_avg}</span>}
            {resp.quality.nova_max != null && <span className="pill">NOVA: {resp.quality.nova_max}</span>}
            <span className="pill">Confidence: {Math.round(resp.plate.overall_confidence * 100)}%</span>
            <span className="pill">Light: {resp.plate.lighting_quality}</span>
            {resp.lookup && (
              <span className="pill" title={`backend: ${resp.lookup.backend ?? "none"}`}>
                {resp.lookup.parquetHits} from DB · {resp.lookup.llmHits} from AI
              </span>
            )}
          </div>
          {resp.plate.suspicious_extras.length > 0 && (
            <div className="mt-3 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
              Likely hidden extras: {resp.plate.suspicious_extras.join(", ")}
            </div>
          )}
          <div className="pt-2"><AllergenWarnings items={resp.items} /></div>
          <div className="pt-3 flex gap-2">
            <button className="btn-primary" onClick={logToToday}>
              <Plus className="w-4 h-4" /> Log to today
            </button>
          </div>
          {resp.warnings.length > 0 && (
            <ul className="mt-3 space-y-1">
              {resp.warnings.map((w, i) => (
                <li key={i} className="text-xs text-warn">⚠ {w}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card p-5">
        <div className="text-sm font-display mb-3">Items detected</div>
        <ul className="divide-y divide-line">
          {resp.items.map((it, i) => (
            <li key={it.id} className="py-3 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[160px]">
                <div className="text-sm flex items-center gap-2">
                  {it.name}
                  {it.match && (
                    <span className={`pill text-[10px] ${it.match.source === "gemini-estimate" ? "border-amber-400/40 text-amber-400" : "border-brand-500/40 text-brand-400"}`}>
                      {it.match.source === "gemini-estimate" ? "AI" : "DB"}
                    </span>
                  )}
                </div>
                <div className="text-xs text-ink-faint">
                  {it.match
                    ? <>matched <span className="text-ink-dim">{it.match.product_name}</span>{it.match.brands ? ` · ${it.match.brands}` : ""} ({Math.round(it.match.matchScore * 100)}%)</>
                    : <span className="text-warn">no match — totals will be zero</span>}
                </div>
                {(it.flags ?? []).length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {it.flags!.map((f) => <span key={f} className="pill text-[10px]">{f.replace("_"," ")}</span>)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input type="number" value={Math.round(it.estimated_grams)} min={0} step={5}
                       className="w-20 h-9 rounded-lg bg-bg-soft border border-line px-2 text-sm tabular-nums"
                       onChange={(e) => adjustItem(i, { estimated_grams: Number(e.target.value || 0) })} />
                <span className="text-xs text-ink-faint">g</span>
                <button className="btn-ghost h-9 px-2" title="Remove" onClick={() => removeItem(i)}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="w-full text-xs text-ink-faint flex flex-wrap gap-3 tabular-nums pt-1">
                <span>{Math.round(it.totals?.kcal ?? 0)} kcal</span>
                <span>P {Math.round(it.totals?.protein_g ?? 0)}g</span>
                <span>C {Math.round(it.totals?.carbs_g ?? 0)}g</span>
                <span>F {Math.round(it.totals?.fat_g ?? 0)}g</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card p-5">
          <div className="text-sm font-display mb-2">Macro detail</div>
          <NutrientBar label="Fiber" value={t.fiber_g} unit="g" target={30} color="bg-brand-500" />
          <NutrientBar label="Sugar" value={t.sugar_g} unit="g" target={50} color="bg-amber-400" />
          <NutrientBar label="Sat fat" value={t.sat_fat_g} unit="g" target={20} color="bg-amber-400" />
          <NutrientBar label="Trans fat" value={t.trans_fat_g} unit="g" target={2} color="bg-bad" />
          <NutrientBar label="Sodium" value={t.sodium_mg} unit="mg" target={2300} color="bg-amber-400" />
          <NutrientBar label="Cholesterol" value={t.cholesterol_mg} unit="mg" target={300} color="bg-amber-400" />
        </div>
        <div className="card p-5">
          <div className="text-sm font-display mb-2">Micros</div>
          <NutrientBar label="Calcium" value={t.calcium_mg} unit="mg" target={1000} />
          <NutrientBar label="Iron" value={t.iron_mg} unit="mg" target={18} />
          <NutrientBar label="Magnesium" value={t.magnesium_mg} unit="mg" target={400} />
          <NutrientBar label="Potassium" value={t.potassium_mg} unit="mg" target={3500} />
          <NutrientBar label="Zinc" value={t.zinc_mg} unit="mg" target={11} />
          <NutrientBar label="Vit C" value={t.vit_c_mg} unit="mg" target={90} />
          <NutrientBar label="Vit D" value={t.vit_d_ug} unit="µg" target={20} />
          <NutrientBar label="Vit B12" value={t.vit_b12_ug} unit="µg" target={2.4} />
          <NutrientBar label="Folate" value={t.folate_ug} unit="µg" target={400} />
        </div>
      </div>
    </div>
  );
}

// Recompute totals after edits in the UI.
function recomputeTotals(r: Resp): Resp {
  const acc = (g: (it: DetectedItem) => number) => r.items.reduce<NutrientTotals>((a, it) => {
    const m = it.match; if (!m) return a;
    const grams = g(it); const f = grams / 100;
    const v = (x: number | null) => (x == null ? 0 : x * f);
    a.kcal += v(m.kcal_100g); a.protein_g += v(m.proteins_100g);
    a.carbs_g += v(m.carbohydrates_100g); a.sugar_g += v(m.sugars_100g);
    a.fat_g += v(m.fat_100g); a.sat_fat_g += v(m.sat_fat_100g);
    a.trans_fat_g += v(m.trans_fat_100g); a.fiber_g += v(m.fiber_100g);
    a.sodium_mg += v(m.sodium_100g) * 1000; a.cholesterol_mg += v(m.cholesterol_100g) * 1000;
    a.calcium_mg += v(m.calcium_100g) * 1000; a.iron_mg += v(m.iron_100g) * 1000;
    a.magnesium_mg += v(m.magnesium_100g) * 1000; a.potassium_mg += v(m.potassium_100g) * 1000;
    a.zinc_mg += v(m.zinc_100g) * 1000;
    a.vit_a_ug += v(m.vit_a_100g) * 1_000_000; a.vit_c_mg += v(m.vit_c_100g) * 1000;
    a.vit_d_ug += v(m.vit_d_100g) * 1_000_000; a.vit_e_mg += v(m.vit_e_100g) * 1000;
    a.vit_b6_mg += v(m.vit_b6_100g) * 1000; a.vit_b12_ug += v(m.vit_b12_100g) * 1_000_000;
    a.folate_ug += v(m.folates_100g) * 1_000_000;
    return a;
  }, { kcal:0,protein_g:0,carbs_g:0,sugar_g:0,fat_g:0,sat_fat_g:0,trans_fat_g:0,fiber_g:0,sodium_mg:0,cholesterol_mg:0,calcium_mg:0,iron_mg:0,magnesium_mg:0,potassium_mg:0,zinc_mg:0,vit_a_ug:0,vit_c_mg:0,vit_d_ug:0,vit_e_mg:0,vit_b6_mg:0,vit_b12_ug:0,folate_ug:0 });
  // Per-item totals refresh
  const items = r.items.map((it) => ({ ...it, totals: itemTotals(it) }));
  return { ...r, items, totals: acc((it) => it.estimated_grams), totalsLow: acc((it) => it.estimated_grams_low), totalsHigh: acc((it) => it.estimated_grams_high) };
}
function itemTotals(it: DetectedItem): NutrientTotals {
  const m = it.match; const grams = it.estimated_grams; const f = grams / 100;
  const v = (x: number | null | undefined) => (x == null ? 0 : x * f);
  return {
    kcal: v(m?.kcal_100g), protein_g: v(m?.proteins_100g),
    carbs_g: v(m?.carbohydrates_100g), sugar_g: v(m?.sugars_100g),
    fat_g: v(m?.fat_100g), sat_fat_g: v(m?.sat_fat_100g),
    trans_fat_g: v(m?.trans_fat_100g), fiber_g: v(m?.fiber_100g),
    sodium_mg: v(m?.sodium_100g) * 1000, cholesterol_mg: v(m?.cholesterol_100g) * 1000,
    calcium_mg: v(m?.calcium_100g) * 1000, iron_mg: v(m?.iron_100g) * 1000,
    magnesium_mg: v(m?.magnesium_100g) * 1000, potassium_mg: v(m?.potassium_100g) * 1000,
    zinc_mg: v(m?.zinc_100g) * 1000,
    vit_a_ug: v(m?.vit_a_100g) * 1_000_000, vit_c_mg: v(m?.vit_c_100g) * 1000,
    vit_d_ug: v(m?.vit_d_100g) * 1_000_000, vit_e_mg: v(m?.vit_e_100g) * 1000,
    vit_b6_mg: v(m?.vit_b6_100g) * 1000, vit_b12_ug: v(m?.vit_b12_100g) * 1_000_000,
    folate_ug: v(m?.folates_100g) * 1_000_000,
  };
}
