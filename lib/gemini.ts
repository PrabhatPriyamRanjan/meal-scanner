// Vision pipeline: 2-pass meal extraction with Gemini, Vertex AI fallback.
//
// Pass 1 — STRUCTURED DETECTION: identify items, grams, prep, visible extras, bbox, confidence.
// Pass 2 — CRITIQUE: catch what pass 1 likely MISSED — hidden oils/butter/sauces, breading,
//           cream, mayo, sugar in drinks, fried-vs-baked. Returns deltas to merge.
//
// If GEMINI_API_KEY hits its quota (429 / RESOURCE_EXHAUSTED), we fall back
// to Vertex AI on the configured project.

import { GoogleGenerativeAI } from "@google/generative-ai";

const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash"; // fast, cheap, multimodal, JSON mode
const PRO_MODEL     = process.env.GEMINI_PRO_MODEL || "gemini-2.5-pro"; // higher accuracy, slower
const VERTEX_MODEL  = process.env.VERTEX_MODEL || "gemini-2.5-flash";

// If pass-1 returns confidence below this OR fewer than this many items on a
// food image, we re-run on Pro. ~3-7s extra latency, much better recall.
const RETRY_CONF_BELOW = 0.55;
const RETRY_IF_ITEMS_BELOW = 1;

const DETECT_SCHEMA = {
  type: "object",
  properties: {
    is_food: { type: "boolean" },
    plate_diameter_cm_estimate: { type: "number", nullable: true },
    lighting_quality: { type: "string", enum: ["good", "ok", "poor"] },
    occlusion_notes: { type: "string", nullable: true },
    overall_confidence: { type: "number" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          canonical_query: { type: "string", description: "lowercase generic search term, e.g. 'chicken breast grilled'" },
          estimated_grams: { type: "number" },
          estimated_grams_low: { type: "number" },
          estimated_grams_high: { type: "number" },
          preparation: { type: "array", items: { type: "string" } },
          visible_extras: { type: "array", items: { type: "string" } },
          confidence: { type: "number" },
          bbox_norm: { type: "array", items: { type: "number" }, description: "x,y,w,h normalized [0..1]" },
        },
        required: ["name", "canonical_query", "estimated_grams", "estimated_grams_low", "estimated_grams_high", "confidence"],
      },
    },
  },
  required: ["is_food", "items", "overall_confidence", "lighting_quality"],
};

const CRITIQUE_SCHEMA = {
  type: "object",
  properties: {
    likely_missed_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          canonical_query: { type: "string" },
          estimated_grams: { type: "number" },
          evidence: { type: "string", description: "WHERE in the image you see it (e.g. 'glossy smear on top bun', 'red drip on plate edge'). If you cannot point to visual evidence, do not add this item." },
          confidence: { type: "number", description: "0..1. How sure are you this is actually present, not just plausible? Use ≤0.5 if speculative." },
          reason: { type: "string" },
        },
        required: ["name", "canonical_query", "estimated_grams", "evidence", "confidence", "reason"],
      },
    },
    grams_corrections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item_index: { type: "integer" },
          new_grams: { type: "number" },
          reason: { type: "string" },
        },
        required: ["item_index", "new_grams", "reason"],
      },
    },
    suspicious_extras: { type: "array", items: { type: "string" } },
  },
  required: ["likely_missed_items", "grams_corrections", "suspicious_extras"],
};

const DETECT_PROMPT = `You are a registered dietitian + food-vision expert. Output ONLY JSON matching the schema.

GOAL: identify EVERY edible item visible in the image with portion estimates accurate enough that totals are within ±15% of ground truth.

──────── STEP 1 — REFERENCE OBJECTS ────────
Before estimating any portion, look for size references and pick the BEST one:
  • dinner plate (~26 cm), salad/bowl (~20 cm), small plate (~20 cm), saucer (~15 cm)
  • mug (~9 cm wide), water glass (~7.5 cm wide)
  • fork (~20 cm), spoon (~17 cm), chopstick (~24 cm)
  • credit card (8.5 × 5.4 cm), coin if visible
  • a human hand (palm ~10 cm)
Set plate_diameter_cm_estimate. If NO reference is visible, say so in occlusion_notes and widen the gram bands.

──────── STEP 2 — DECOMPOSE ────────
Mixed dishes (curries, stir-fries, salads, casseroles, sandwiches, pizza) MUST be broken into ingredients with proportions.
Example: a chicken biryani plate → ["basmati rice cooked" 200g, "chicken thigh cooked" 90g, "ghee" 8g, "yogurt raita" 30g, "cilantro" 2g].
Sandwiches → bread (each slice), filling, condiments separately.
Pizza → crust, sauce, cheese, toppings separately.

──────── STEP 3 — CANONICAL QUERY RULES ────────
For each item set canonical_query as a SHORT generic name suitable for a USDA/OFF lookup.
  ✓ "white rice cooked"   ✗ "fluffy basmati rice with ghee on the side"
  ✓ "chicken breast grilled"   ✗ "perfectly seared organic chicken breast"
  ✓ "olive oil"   ✗ "extra-virgin first-press olive oil"
Order: [main food] [form/state]. Lowercase. Two to four words is the sweet spot.

──────── STEP 4 — PORTION ESTIMATION ────────
Per item give estimated_grams + low/high band (be HONEST: low/high are 80%/120% of estimate when confident, 50%/200% when not).
Liquids in cups/glasses → estimate ml (1 ml ≈ 1 g for water-based; oils 0.92 g/ml).
Use volume × density when shape is regular; visual matching when not.

──────── STEP 5 — VISIBLE EXTRAS ────────
List what you can SEE on the food: oil sheen, sauce drizzle, cheese melt, butter pat, syrup, dressing, breading, mayo, sour cream, grated cheese.
DO NOT include cooking-method-implied invisibles here (the critique pass handles those).
DO NOT guess condiments, pickles, sauces, cheese, or toppings unless you can clearly see them in the image. "Burgers usually have X" is NOT visible evidence — only what is actually in this photo counts.
If you can see an item only partially (edge of patty, half a leaf), include it but lower confidence. If you cannot see it at all, omit it.

──────── STEP 6 — CONFIDENCE ────────
Per-item confidence 0..1: how sure you are about (a) the identification AND (b) the portion. Lower of the two.
overall_confidence: weighted average across items, factoring lighting and occlusion.

──────── EDGE CASES ────────
• Empty/non-food image → is_food=false, items=[].
• Multiple servings on one platter → still itemize once; do NOT divide. Note "family-style" in occlusion_notes.
• Beverages → ALWAYS itemize separately even if part of the meal.
• Food in packaging/wrapper → identify the food, not the wrapper.
• Blurry/dark → set lighting_quality and lower confidences accordingly.

Begin.`;

const CRITIQUE_PROMPT = (firstPassJson: string) => `You are auditing the detection below against the IMAGE. Your job is accuracy, not addition.

Initial detection:
${firstPassJson}

CORE RULE — EVIDENCE OR NOTHING.
Only ADD an item if you can point to specific visual evidence of it in THIS image (a glossy smear, a colored drip, melted cheese strands, breading texture, a separate ramekin, etc.). For each addition you MUST fill the "evidence" field with WHERE in the image you see it. "Burgers usually come with ketchup/mayo/pickles", "fries are usually salted", "this dish is typically cooked in oil" — these are NOT evidence. Do NOT add an item based on prior probability.

If you are not sure, OMIT the item and instead put a short note in "suspicious_extras" (e.g. "possibly mayo on bun — not clearly visible"). Suspicious_extras are surfaced to the user as a soft warning; they do NOT change totals. This is the safer place for guesses.

Confidence rule: anything you add with confidence < 0.6 should usually go into suspicious_extras instead.

Now check, in this order:
1. SEPARATE CONTAINERS / RAMEKINS: a small cup of dipping sauce, ketchup, mayo, dressing? If you can see the cup AND its contents, ADD it with grams. If you can only see an empty wrapper or paper, do not add.
2. VISIBLE BUT MISSED: a side, a garnish, a drink, a piece of bread, a wedge of fruit that pass-1 forgot. Add it.
3. VISIBLE TOPPINGS / FILLINGS: cheese melt strings, lettuce edge, tomato slice, pickle slice, onion ring — only if you can actually see them inside or peeking out of the food.
4. HIDDEN COOKING FATS: oil/butter absorbed into rice, vegetables, or pan-fried items. ONLY if there is a sheen, glistening surface, or browning consistent with frying. Otherwise put "likely cooked in oil" into suspicious_extras and don't add grams.
5. PORTION CORRECTIONS: re-measure against the plate/box/hand reference. Use grams_corrections.
6. FRIED vs BAKED vs STEAMED misclassification.

Return JSON:
- likely_missed_items: items with VISUAL EVIDENCE only. Each must have an "evidence" field describing where in the image. confidence ≥ 0.6 expected.
- grams_corrections: index of existing item + new grams + why.
- suspicious_extras: short user-facing strings for things you SUSPECT but cannot see (e.g. "burger may contain mayo", "fries likely salted"). These are warnings, not items.`;

type Pass1 = {
  is_food: boolean;
  plate_diameter_cm_estimate: number | null;
  lighting_quality: "good" | "ok" | "poor";
  occlusion_notes: string | null;
  overall_confidence: number;
  items: Array<{
    name: string; canonical_query: string;
    estimated_grams: number; estimated_grams_low: number; estimated_grams_high: number;
    preparation?: string[]; visible_extras?: string[]; confidence: number;
    bbox_norm?: number[];
  }>;
};
type Pass2 = {
  likely_missed_items: Array<{ name: string; canonical_query: string; estimated_grams: number; reason: string; evidence?: string; confidence?: number }>;
  grams_corrections: Array<{ item_index: number; new_grams: number; reason: string }>;
  suspicious_extras: string[];
};

export type VisionResult = {
  pass1: Pass1;
  pass2: Pass2;
  modelInfo: { primary: string; usedFallback: boolean; usedPro: boolean };
};

async function callGemini(prompt: string, imageB64: string, mime: string, schema: any, modelName?: string): Promise<any> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY not set");
  const genai = new GoogleGenerativeAI(key);
  const model = genai.getGenerativeModel({
    model: modelName || PRIMARY_MODEL,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: schema,
      temperature: 0.2,
    },
  });
  const parts: any[] = [];
  if (imageB64) parts.push({ inlineData: { data: imageB64, mimeType: mime } });
  parts.push({ text: prompt });
  const r = await model.generateContent(parts);
  return JSON.parse(r.response.text());
}

async function callVertex(prompt: string, imageB64: string, mime: string, schema: any): Promise<any> {
  const project = process.env.VERTEX_PROJECT_ID;
  const location = process.env.VERTEX_LOCATION || "us-central1";
  if (!project) throw new Error("VERTEX_PROJECT_ID not set");
  // Lazy import so the dep isn't loaded unless we actually fall back.
  const { VertexAI } = await import("@google-cloud/vertexai");
  const vertex = new VertexAI({ project, location });
  const model = vertex.getGenerativeModel({
    model: VERTEX_MODEL,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: schema as any,
      temperature: 0.2,
    },
  });
  const parts: any[] = [];
  if (imageB64) parts.push({ inlineData: { data: imageB64, mimeType: mime } });
  parts.push({ text: prompt });
  const r = await model.generateContent({
    contents: [{ role: "user", parts }],
  });
  const text = r.response.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  return JSON.parse(text);
}

async function callWithFallback(prompt: string, imageB64: string, mime: string, schema: any, modelName?: string) {
  let usedFallback = false;
  try {
    const data = await callGemini(prompt, imageB64, mime, schema, modelName);
    return { data, usedFallback };
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const quota = msg.includes("RESOURCE_EXHAUSTED") || msg.includes("429") || msg.includes("quota");
    if (!quota && !process.env.FORCE_VERTEX) throw e;
    console.warn(`[gemini] falling back to Vertex (${quota ? "quota" : "forced"}): ${msg.slice(0, 140)}`);
    usedFallback = true;
    const data = await callVertex(prompt, imageB64, mime, schema);
    return { data, usedFallback };
  }
}

function shouldRetryOnPro(p1: Pass1): boolean {
  if (!p1?.is_food) return false;
  if (!Array.isArray(p1.items) || p1.items.length < RETRY_IF_ITEMS_BELOW) return true;
  if ((p1.overall_confidence ?? 0) < RETRY_CONF_BELOW) return true;
  // Many low-confidence items is also a red flag.
  const lowItems = p1.items.filter((i) => (i.confidence ?? 0) < 0.5).length;
  if (p1.items.length > 0 && lowItems / p1.items.length > 0.6) return true;
  return false;
}

export async function analyzeImage(imageB64: string, mime: string): Promise<VisionResult> {
  // Pass 1 — fast model first.
  const t1 = Date.now();
  let { data: pass1, usedFallback: f1 } = await callWithFallback(DETECT_PROMPT, imageB64, mime, DETECT_SCHEMA);
  let usedPro = false;

  if (!pass1?.is_food) {
    return {
      pass1: { is_food: false, items: [], overall_confidence: 0, lighting_quality: "poor",
               plate_diameter_cm_estimate: null, occlusion_notes: null },
      pass2: { likely_missed_items: [], grams_corrections: [], suspicious_extras: [] },
      modelInfo: { primary: PRIMARY_MODEL, usedFallback: f1, usedPro: false },
    };
  }

  // Confidence-gated upgrade to Pro.
  if (shouldRetryOnPro(pass1) && process.env.DISABLE_PRO_RETRY !== "1") {
    console.warn(`[vision] flash returned weak result (items=${pass1.items?.length ?? 0}, conf=${pass1.overall_confidence}). Retrying on ${PRO_MODEL}.`);
    try {
      const proRes = await callWithFallback(DETECT_PROMPT, imageB64, mime, DETECT_SCHEMA, PRO_MODEL);
      pass1 = proRes.data; f1 = f1 || proRes.usedFallback; usedPro = true;
    } catch (e) {
      console.warn(`[vision] pro retry failed: ${(e as Error).message}`);
    }
  }
  console.log(`[vision] pass1: ${pass1.items?.length ?? 0} items in ${Date.now() - t1}ms (pro=${usedPro})`);

  const t2 = Date.now();
  const { data: pass2, usedFallback: f2 } =
    await callWithFallback(CRITIQUE_PROMPT(JSON.stringify(pass1)), imageB64, mime, CRITIQUE_SCHEMA);
  console.log(`[vision] pass2: +${pass2.likely_missed_items?.length ?? 0} added, ${pass2.grams_corrections?.length ?? 0} corrected in ${Date.now() - t2}ms`);

  return {
    pass1, pass2,
    modelInfo: { primary: usedPro ? PRO_MODEL : PRIMARY_MODEL, usedFallback: f1 || f2, usedPro },
  };
}

// Direct nutrient estimation when OFF lookup misses entirely.
// All values are PER 100 g of food.
// Macros in g; sodium/cholesterol/most micros in mg; vitamins A/D in µg.
// We force the units explicitly so we don't conflict with OFF's gram-based per-100g format.
const FALLBACK_NUTRIENT_SCHEMA = {
  type: "object",
  properties: {
    kcal_100g: { type: "number", description: "kcal per 100 g" },
    proteins_100g: { type: "number", description: "protein g per 100 g" },
    carbohydrates_100g: { type: "number" },
    sugars_100g: { type: "number" },
    fat_100g: { type: "number" },
    sat_fat_100g: { type: "number" },
    fiber_100g: { type: "number" },
    sodium_mg_100g: { type: "number", description: "milligrams of sodium per 100 g" },
    cholesterol_mg_100g: { type: "number" },
    calcium_mg_100g: { type: "number" },
    iron_mg_100g: { type: "number" },
    potassium_mg_100g: { type: "number" },
    vit_c_mg_100g: { type: "number" },
    confidence: { type: "number" },
  },
  required: ["kcal_100g", "proteins_100g", "carbohydrates_100g", "fat_100g"],
};

export async function estimateNutrientsByName(name: string, prep: string[] = []): Promise<any | null> {
  const prompt = `You are a USDA SR food-composition database. Provide per-100g nutrition for:
"${name}" (preparation: ${prep.join(", ") || "default"}).
Use USDA SR values. Return JSON exactly matching the schema. Be precise about units —
sodium/cholesterol/calcium/iron/potassium/vit C are MILLIGRAMS per 100 g.`;
  try {
    const { data } = await callWithFallback(prompt, "", "image/jpeg", FALLBACK_NUTRIENT_SCHEMA);
    return data;
  } catch {
    return null;
  }
}
