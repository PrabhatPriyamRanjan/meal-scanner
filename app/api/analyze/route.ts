import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { analyzeImage, estimateNutrientsByName } from "@/lib/gemini";
import { lookupFood, backendName } from "@/lib/off-lookup";
import { composeItem, plateTotals, aggregateQuality } from "@/lib/compose";
import type { AnalyzeResponse, DetectedItem, FoodMatch, Per100g } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB upload cap

export async function POST(req: NextRequest): Promise<NextResponse<AnalyzeResponse>> {
  try {
    const ct = req.headers.get("content-type") || "";
    let buf: Buffer; let mime: string;

    if (ct.startsWith("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("image");
      if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "no image" }, { status: 400 });
      if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, error: "image too large (max 8MB)" }, { status: 413 });
      buf = Buffer.from(await file.arrayBuffer());
      mime = file.type || "image/jpeg";
    } else {
      // accept JSON {imageB64, mime}
      const body = await req.json();
      if (!body?.imageB64) return NextResponse.json({ ok: false, error: "no imageB64" }, { status: 400 });
      buf = Buffer.from(body.imageB64, "base64");
      if (buf.length > MAX_BYTES) return NextResponse.json({ ok: false, error: "image too large (max 8MB)" }, { status: 413 });
      mime = body.mime || "image/jpeg";
    }

    const imageHash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
    const imageB64 = buf.toString("base64");

    const vision = await analyzeImage(imageB64, mime);
    if (!vision.pass1.is_food) {
      return NextResponse.json({
        ok: true, imageHash,
        items: [],
        plate: {
          diameter_cm_estimate: null, lighting_quality: vision.pass1.lighting_quality,
          occlusion_notes: null, overall_confidence: 0, is_food: false, suspicious_extras: [],
        },
        totals: zero(), totalsLow: zero(), totalsHigh: zero(),
        quality: { nutriscore_avg: null, nova_max: null, additives_total: null },
        warnings: ["No food detected in this image."],
        modelInfo: vision.modelInfo,
        lookup: { backend: null, parquetHits: 0, llmHits: 0, misses: 0, trace: [] },
      });
    }

    // Merge pass1 + pass2
    const merged: DetectedItem[] = vision.pass1.items.map((it, i) => ({
      id: `${imageHash}-${i}`,
      name: it.name,
      canonical_query: it.canonical_query,
      estimated_grams: it.estimated_grams,
      estimated_grams_low: it.estimated_grams_low,
      estimated_grams_high: it.estimated_grams_high,
      preparation: it.preparation ?? [],
      visible_extras: it.visible_extras ?? [],
      confidence: it.confidence,
      bbox_norm: it.bbox_norm as any,
    }));

    for (const corr of vision.pass2.grams_corrections ?? []) {
      const tgt = merged[corr.item_index];
      if (tgt) {
        tgt.estimated_grams = corr.new_grams;
        tgt.estimated_grams_low = Math.max(0, corr.new_grams * 0.8);
        tgt.estimated_grams_high = corr.new_grams * 1.25;
        tgt.flags = [...(tgt.flags ?? []), "critique_corrected"];
      }
    }
    // Evidence gate: only fold critique additions into the plate when the model
    // claims it actually SAW the item. Anything below the bar becomes a soft
    // warning instead of phantom calories.
    const CRITIQUE_MIN_CONF = 0.6;
    const extraSuspicious: string[] = [];
    (vision.pass2.likely_missed_items ?? []).forEach((m: any, i: number) => {
      const conf = typeof m.confidence === "number" ? m.confidence : 0.45;
      const ev = String(m.evidence ?? "").trim().toLowerCase();
      const hasEvidence = ev.length > 0
        && !/usually|typical|commonly|likely|might|may be|could be|probably/.test(ev);
      if (conf < CRITIQUE_MIN_CONF || !hasEvidence) {
        extraSuspicious.push(`${m.name} — not clearly visible (skipped)`);
        return;
      }
      merged.push({
        id: `${imageHash}-extra-${i}`,
        name: m.name,
        canonical_query: m.canonical_query,
        estimated_grams: m.estimated_grams,
        estimated_grams_low: Math.max(0, m.estimated_grams * 0.5),
        estimated_grams_high: m.estimated_grams * 1.5,
        preparation: [],
        visible_extras: [],
        confidence: Math.min(0.7, conf),
        flags: ["critique_added", "hidden_extra"],
      });
    });

    // === Two-way lookup: Parquet first, then LLM ============================
    //
    //   for each item:
    //     1. lookupFood(q) → tries q, broadens, returns best Parquet match
    //     2. if score < threshold → ask Gemini for per-100g estimate
    //     3. if Gemini also fails → leave item with no match (compose handles)
    //
    //  Each item ends up tagged with `source` so the UI can show provenance.
    // =======================================================================
    const composed: DetectedItem[] = [];
    const warnings: string[] = [];
    const lookupTrace: Array<{ name: string; tried: string[]; source: string; score: number; cached: boolean }> = [];
    let parquetHits = 0, llmHits = 0, totalMisses = 0;

    for (const it of merged) {
      let match: FoodMatch | null = null;
      let triedQueries: string[] = [];
      let fromCache = false;

      try {
        const r = await lookupFood(it.canonical_query, 3);
        match = r.match; triedQueries = r.triedQueries; fromCache = r.fromCache;
        if (match) parquetHits++;
      } catch (e: any) {
        warnings.push(`OFF lookup failed for "${it.name}": ${e.message}`);
      }

      if (!match) {
        // Fallback: Gemini direct estimate. Always answers — the "miss" case
        // here is when the schema fails entirely, which is rare.
        const est = await estimateNutrientsByName(it.canonical_query, it.preparation);
        if (est) {
          const mgToG = (v: any) => (typeof v === "number" ? v / 1000 : null);
          match = {
            product_name: it.name, brands: null,
            nutriscore_grade: null, nova_group: null,
            kcal_100g: est.kcal_100g ?? null,
            proteins_100g: est.proteins_100g ?? null,
            carbohydrates_100g: est.carbohydrates_100g ?? null,
            sugars_100g: est.sugars_100g ?? null,
            fat_100g: est.fat_100g ?? null,
            sat_fat_100g: est.sat_fat_100g ?? null,
            trans_fat_100g: null,
            fiber_100g: est.fiber_100g ?? null,
            salt_100g: null,
            sodium_100g: mgToG(est.sodium_mg_100g),
            cholesterol_100g: mgToG(est.cholesterol_mg_100g),
            calcium_100g: mgToG(est.calcium_mg_100g),
            iron_100g: mgToG(est.iron_mg_100g),
            magnesium_100g: null,
            potassium_100g: mgToG(est.potassium_mg_100g),
            zinc_100g: null,
            vit_a_100g: null,
            vit_c_100g: mgToG(est.vit_c_mg_100g),
            vit_d_100g: null,
            vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
            source: "gemini-estimate",
            matchScore: est.confidence ?? 0.5,
          };
          llmHits++;
        } else {
          totalMisses++;
        }
      }

      lookupTrace.push({
        name: it.name,
        tried: triedQueries,
        source: match?.source ?? "none",
        score: match?.matchScore ?? 0,
        cached: fromCache,
      });

      composed.push(composeItem(it, match));
    }

    console.log(`[analyze] lookup: parquet=${parquetHits}  llm=${llmHits}  miss=${totalMisses}  backend=${backendName()}`);

    const { total, low, high } = plateTotals(composed);
    const quality = aggregateQuality(composed);

    if (backendName() == null) warnings.push("Nutrition database not loaded — using AI estimates only. Run `npm run etl:off` for full accuracy.");
    if (vision.modelInfo.usedFallback) warnings.push("Vertex AI fallback used (Gemini quota).");
    if (vision.modelInfo.usedPro) warnings.push("Upgraded to Gemini Pro (initial result was low-confidence).");

    return NextResponse.json({
      ok: true,
      imageHash,
      items: composed,
      plate: {
        diameter_cm_estimate: vision.pass1.plate_diameter_cm_estimate,
        lighting_quality: vision.pass1.lighting_quality,
        occlusion_notes: vision.pass1.occlusion_notes,
        overall_confidence: vision.pass1.overall_confidence,
        is_food: true,
        suspicious_extras: [...(vision.pass2.suspicious_extras ?? []), ...extraSuspicious],
      },
      totals: total, totalsLow: low, totalsHigh: high,
      quality,
      warnings,
      modelInfo: vision.modelInfo,
      lookup: { backend: backendName() === null ? null : (`off-${backendName()}` as any), parquetHits, llmHits, misses: totalMisses, trace: lookupTrace },
    });
  } catch (e: any) {
    console.error(e);
    return NextResponse.json({ ok: false, error: e?.message ?? "analyze failed" }, { status: 500 });
  }
}

function zero() {
  return {
    kcal: 0, protein_g: 0, carbs_g: 0, sugar_g: 0, fat_g: 0, sat_fat_g: 0, trans_fat_g: 0,
    fiber_g: 0, sodium_mg: 0, cholesterol_mg: 0,
    calcium_mg: 0, iron_mg: 0, magnesium_mg: 0, potassium_mg: 0, zinc_mg: 0,
    vit_a_ug: 0, vit_c_mg: 0, vit_d_ug: 0, vit_e_mg: 0, vit_b6_mg: 0, vit_b12_ug: 0, folate_ug: 0,
  };
}
