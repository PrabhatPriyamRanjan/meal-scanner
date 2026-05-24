# Meal Plate Analyzer — Execution Plan

## Goal
A web app that analyzes a meal photo and returns the most accurate nutrition possible (macros + micros), better than typical market apps. Web first; Android later. Modern, interactive UI. User progress tracking. Global launch readiness.

---

## Architecture (decided)

```
[ Browser (Next.js + React + Tailwind + shadcn/ui) ]
        │  (image upload / camera capture)
        ▼
[ Next.js API routes ]
        │
        ├──► Gemini Vision (gemini-2.5-flash) — primary analyzer
        │    fallback: Vertex AI (amw-dna-coe-working-ds-dev / us-central1)
        │
        ├──► Local Nutrition Index (DuckDB over OpenFoodFacts Parquet)
        │    — built once from the 11GB CSV → ~1-2GB Parquet
        │    — fuzzy name match + brand match → per-100g nutrient row
        │
        └──► Meal Composer
             — combine vision items × quantities × OFF nutrients
             — confidence + uncertainty bands
             — flag "extras" (oil, butter, sugar, sauces) the user might not have logged
```

**Why this stack**
- Next.js (App Router): one repo, SSR + API, easy Vercel deploy, easy PWA → Capacitor for Android later.
- DuckDB (in-process): can scan multi-GB Parquet from a Node child process or via `duckdb` npm pkg. Zero infra, runs on any host.
- OpenFoodFacts is the world's largest open product DB → real per-100g nutrients incl. micros where available. We do NOT load 11 GB into the browser; we **preprocess once** to a Parquet with the columns we need, then query at request time.
- Gemini for vision (cheap, multimodal, structured JSON output). Vertex as automatic fallback.

---

## Data pipeline (the "what to do with the 11 GB CSV" answer)

We do **not** ship the CSV. We do a one-time ETL:

1. **Stream-parse** the CSV (it's pipe-or-tab separated; OFF uses TAB).
2. **Project** down to ~30 columns we actually need:
   - identity: `code`, `product_name`, `brands`, `categories_tags`, `countries_tags`, `lang`
   - serving: `serving_size`, `serving_quantity`
   - macros (per 100g): `energy-kcal_100g`, `proteins_100g`, `carbohydrates_100g`, `sugars_100g`, `fat_100g`, `saturated-fat_100g`, `trans-fat_100g`, `fiber_100g`, `salt_100g`, `sodium_100g`
   - micros (per 100g): `calcium_100g`, `iron_100g`, `magnesium_100g`, `potassium_100g`, `zinc_100g`, `vitamin-a_100g`, `vitamin-c_100g`, `vitamin-d_100g`, `vitamin-e_100g`, `vitamin-b6_100g`, `vitamin-b12_100g`, `folates_100g`, `cholesterol_100g`
   - quality: `nutriscore_grade`, `nova_group`, `ecoscore_grade`, `additives_n`, `ingredients_text`, `allergens_tags`
3. **Filter** to rows with `product_name` AND at least `energy-kcal_100g` non-null (drops most empty rows).
4. **Write** a Parquet partitioned by first letter of normalized name → fast prefix lookups.
5. **Build** a lightweight `name_index.parquet` (lower-cased, ascii-folded name + tokens) for fuzzy match.
6. Output: `data/off/products.parquet` (~1–2 GB) + `data/off/name_index.parquet` (~100 MB).

This is run **once**, offline, by `npm run etl:off`. The web app only reads the Parquet at runtime via DuckDB (lazy, columnar — milliseconds per query).

---

## Vision pipeline (accuracy is the moat)

Two-pass extraction so we don't lose precision:

**Pass 1 — Structured detection** (Gemini JSON mode, schema-constrained):
```json
{
  "items": [{
    "name": "grilled chicken breast",
    "canonical_query": "chicken breast grilled",
    "estimated_grams": 120,
    "estimated_grams_low": 100,
    "estimated_grams_high": 150,
    "preparation": ["grilled", "no skin"],
    "visible_extras": ["olive oil glaze"],
    "confidence": 0.82,
    "bbox_norm": [0.1,0.2,0.5,0.6]
  }],
  "plate_diameter_cm_estimate": 26,
  "lighting_quality": "good",
  "occlusion_notes": "rice partly covered by chicken",
  "overall_confidence": 0.78
}
```

**Pass 2 — Critique/refine** (second Gemini call): "Given the above, what did you likely MISS or UNDER/OVER-estimate? Specifically check for: hidden oil/butter/ghee, dressings, sauces, cheese, sugar in drinks, breading, cream, mayo, fried-vs-baked." Returns deltas. We merge.

**Then** for each item, query OFF index → multiply per-100g × estimated grams → compose plate totals with proper error propagation.

### Boundary cases we explicitly handle
- Mixed dishes (curry, salad, stir-fry) → Gemini decomposes into ingredients with proportions.
- Hidden ingredients (oil, butter, sugar in drinks) → Pass-2 critique surfaces them as "likely extras."
- Multiple servings on one plate, family-style → ask user "is this for one person?"
- Beverages (often forgotten) → explicitly probed.
- Empty/non-food images → reject with a friendly message.
- Bad lighting / blurry → return `lighting_quality` and warn.
- Unknown regional dishes → free-text `ingredients_text` from OFF + Gemini's nutrient estimate as fallback.
- Ambiguous portion (no reference object) → ask user to confirm with a slider, default to plate-diameter heuristic.
- OFF miss → fall back to Gemini direct nutrient estimate (lower confidence flag).

---

## Feature set (target: replace 3+ apps on user's phone)

### Core analyzer
- [ ] Drag-drop / click-to-upload / live camera capture (PWA `getUserMedia`)
- [ ] Two-pass Gemini extraction with critique
- [ ] OFF nutrient lookup with fuzzy match (Levenshtein + token overlap)
- [ ] Vertex AI fallback when Gemini quota exhausted
- [ ] Editable item list (user can adjust grams, add/remove items, swap matches)
- [ ] Per-item and total: kcal, P/C/F, fiber, sugar, sat-fat, trans-fat, sodium, cholesterol
- [ ] Micros panel: Ca, Fe, Mg, K, Zn, Vit A/C/D/E/B6/B12, folate
- [ ] Quality scores: NutriScore grade, NOVA group, additives count
- [ ] Confidence bands on every number
- [ ] "Hidden extras" callout (oil, butter, sauces detected) with toggle to include/exclude

### User progress (the "stickiness")
- [ ] Daily log (local-first via IndexedDB, optional Supabase sync)
- [ ] Goals: kcal target, macro split, micro adequacy (RDA-based)
- [ ] Streaks + weekly recap
- [ ] Trend charts (Recharts): kcal, macros, top-deficient micros, NutriScore avg
- [ ] Photo gallery of past meals
- [ ] CSV / JSON export
- [ ] Share-card (PNG render of meal breakdown for social)

### Health & lifestyle
- [ ] Allergy / dietary preference profile (vegan, halal, gluten-free, etc.) → flag offending items
- [ ] Diabetes-friendly mode (GI/GL where data allows)
- [ ] Hydration tracker (water log, tied to body weight)
- [ ] Activity bridge: import steps from Apple Health / Google Fit (later)
- [ ] Custom recipe builder (compose your own multi-ingredient meal, save)
- [ ] Barcode scan as alternative to photo (uses same OFF DB, exact match)

### Modern/interactive UI
- [ ] Tailwind + shadcn/ui + Framer Motion
- [ ] Dark mode default, system aware
- [ ] Plate visualization: animated ring chart with item slices
- [ ] Drag-to-adjust grams with haptic-style number-roller
- [ ] Skeletons during analysis, optimistic UI
- [ ] Mobile-first responsive, 44px tap targets
- [ ] PWA manifest + service worker → installable on mobile

### Global launch readiness
- [ ] i18n scaffolding (next-intl) — English first, hooks for ES, HI, AR, ZH, FR, PT
- [ ] Region-aware nutrient labels (US: Vitamin A in IU vs EU: µg RAE)
- [ ] Unit toggle: g / oz, kcal / kJ, ml / fl-oz
- [ ] Country-specific RDA tables (US, EU, IN, UK)
- [ ] GDPR-ready: local-first by default, explicit consent for cloud sync, data export, "delete my data" button
- [ ] Privacy-first analytics (Plausible-style, no PII)
- [ ] SEO: server-rendered marketing page, OpenGraph for share-cards
- [ ] Robots/sitemap, structured data for the marketing pages

### Android path (later, but design for it now)
- [ ] PWA-first means most code transfers
- [ ] Capacitor wrapper for camera + native share + Health Connect
- [ ] Touch-first interactions already designed

---

## Implementation order (this session)

1. ✅ Plan written (this file)
2. [ ] Scaffold Next.js 14 (App Router, TS, Tailwind)
3. [ ] ETL script (`scripts/etl-off.mjs`) — streaming CSV → Parquet, runnable now
4. [ ] OFF lookup module (`lib/off.ts`) — DuckDB query w/ fuzzy
5. [ ] Gemini client (`lib/gemini.ts`) with Vertex fallback
6. [ ] API route `POST /api/analyze` — image in → structured nutrition out
7. [ ] UI: upload → analysis → editable plate breakdown
8. [ ] Dashboard: today + 7-day trend (IndexedDB store)
9. [ ] Settings: goals, units, region, allergens
10. [ ] PWA manifest + service worker
11. [ ] Verify end-to-end with a real meal photo
12. [ ] Author run-skill at `.claude/skills/run-meal-scanner/`

I'll lean on subagents to parallelize ETL + UI work where independent.

---

## Decision log
- **DuckDB over Postgres+pgvector**: zero infra, file-based, fast scans on Parquet, embeddable.
- **Local-first storage** (IndexedDB via Dexie) instead of forcing cloud accounts upfront — drives adoption, GDPR-friendly. Cloud sync is opt-in.
- **Two-pass Gemini** instead of one-shot — the critique pass catches the hidden-oil/butter problem that kills accuracy in MyFitnessPal/Cronometer style apps.
- **OFF as ground truth** — best free nutrient DB on Earth, branded products give barcode scan parity with commercial apps.
- **Confidence bands everywhere** — honest UX. Other apps lie with false precision ("207 kcal").

---

## Review (final)

### Shipped
- Next.js 14 / TS / Tailwind app with App Router
- 5 pages: Landing, Scan, Dashboard, Recipes (placeholder), Settings
- Two-pass Gemini vision (`gemini-2.5-flash`) with Vertex AI fallback (`amw-dna-coe-working-ds-dev`)
- OFF ETL with cleaning gates (no_name, no_kcal, kcal>900, macros>100, P+C+F>105, dedupe by name+brand) and a per-run drop-count audit at `data/off/etl-report.json`
- Three-backend lookup adapter: parquet (local) / lite-json (Vercel free) / supabase (paid)
- Editable plate breakdown with confidence bands, hidden-extras callout, per-item adjust + remove
- Local-first IndexedDB store via Dexie (meals, water, settings)
- 7-day energy chart, daily targets, water tracker
- Settings: goals, region, units, allergens, diet, diabetes mode, JSON export, wipe
- PWA manifest + service worker
- Global launch checklist at `docs/LAUNCH.md`
- Run-skill at `.claude/skills/run-meal-scanner/SKILL.md`

### Verified end-to-end
- `npx tsc --noEmit` clean
- All 5 pages return 200 OK
- `POST /api/analyze` with a 138 KB Unsplash meal photo:
  - 11 items detected, 889 kcal, 56 g protein, sodium 392 mg
  - Confidence band 628–1175 kcal
  - Two-pass critique correctly *increased* tofu from 120 g → 180 g (caught under-estimate)
  - Plate confidence 0.95
- Sodium unit bug found and fixed (Gemini returns mg/100g, OFF stores g/100g)

### Vercel free tier ready
- `data/off/products.parquet` is gitignored — does not deploy
- `public/data/off-lite.json` (~3 MB) ships with the app
- `next.config.mjs` excludes `duckdb` and `@google-cloud/vertexai` from the lambda bundle
- Local-first storage means zero stateful infra required

### Boundary cases handled
- Non-food image → friendly empty state
- OFF miss → Gemini direct nutrient estimate (flagged `off_miss`)
- Gemini quota exhaustion → automatic Vertex fallback
- Hidden extras (oil, sauces) → second-pass critique surfaces them
- Portion under/over → critique pass corrects with reason
- Bad lighting → flagged in plate metadata

### Not done (future work)
- Barcode scanner (component placeholder; uses same OFF index when wired)
- Capacitor wrapper for Android
- Apple Health / Google Fit / Health Connect bridges
- Recipe builder UI
- Cloud sync (Supabase) — adapter stub is in place
- i18n locale files (next-intl scaffolding ready, strings still hard-coded)

