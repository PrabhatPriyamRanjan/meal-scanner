# Plate IQ

**AI nutrition coach.** Snap a photo of your meal — Plate IQ identifies every item, looks up real per-100g nutrition from a 2.2M-product local database, and logs it with confidence bands. Local-first, installable as a PWA, no login.

> Built end-to-end as a solo project to explore production-grade vision LLM pipelines, hybrid lexical + semantic search, and local-first product engineering.

---

## Features

- **2-pass vision pipeline** — Gemini 2.5 Flash detects items + portions; a second critique pass audits for hidden cooking fats, missed sides, and portion errors. Auto-retries on Pro for low-confidence plates. ±15% kcal accuracy target.
- **Hybrid food search** — DuckDB lexical over a 2.2M-row OpenFoodFacts Parquet + ONNX MiniLM semantic embeddings (in-process via `@xenova/transformers`). Sub-100ms matches; "rajma" finds "kidney bean curry."
- **Voice meal logging** — Web Speech API → Gemini structured-output parse → resolved DB rows.
- **Browser-native barcode scanner** — `BarcodeDetector` API with rear-camera stream; falls back to remote OFF API when the local DB misses.
- **BMR auto-goal calculator** — Mifflin-St Jeor + activity multiplier → kcal/protein/carbs/fat/fiber/water.
- **Region-aware micronutrient watch** — 12 micros + fiber tracked against US/EU/UK/IN RDAs over a 7-day window; surfaces deficiencies with food suggestions.
- **AI weekly recap** — Gemini structured output with deterministic fallback when quota is exhausted.
- **Streak system** — daily streak with weekly "freeze" buffer; one missed day per ISO-week doesn't break a 60-day streak.
- **Allergen detection** — keyword match across detected/scanned items at log time.
- **Plus**: fasting timer, weight tracker (with 7-day MA), mood tags, day journal, hydration reminders, meal photo grid, saved recipes.
- **Local-first PWA** — Dexie/IndexedDB persistence, service worker for offline, installable on iOS + Android, **all user data stays on-device.**

## Tech stack

**Frontend:** Next.js 14 (App Router) · TypeScript · Tailwind CSS · Framer Motion · Recharts · Lucide

**AI / ML:** Google Gemini 2.5 Flash + Pro · Vertex AI (fallback) · `@xenova/transformers` (ONNX MiniLM)

**Data:** DuckDB · Parquet · OpenFoodFacts (11 GB CSV → 1.5 GB partitioned Parquet via streaming ETL)

**Storage:** Dexie / IndexedDB (local-first) · Service Worker · PWA manifest

**Web platform APIs:** Web Speech · BarcodeDetector · `getUserMedia` · Notifications

---

## Getting started

```bash
# 1. Install
npm install

# 2. Set up environment
cp .env.local.example .env.local
# then edit .env.local and add your GEMINI_API_KEY

# 3. (Optional) Build the OFF nutrition database
#    - downloads ~11 GB CSV; produces ~1.5 GB Parquet; takes ~20 min on a fast disk
npm run etl:off

# 4. Run dev server
npm run dev
# → http://localhost:3000
```

Without the OFF parquet, the app still works — barcode lookups fall back to the remote OFF API and search uses a 12k-row "lite" JSON shipped under `public/data/off-lite.json`.

## Architecture

```
   ┌────────────┐     ┌──────────────────┐    ┌────────────────────┐
   │  Browser   │     │  Next.js API     │    │  Gemini 2.5        │
   │  (PWA)     │ ──► │  /api/analyze    │ ──►│  Flash → Pro       │
   │            │     │  /api/suggest    │    │  (2-pass vision)   │
   └────────────┘     │  /api/recap      │    └────────────────────┘
        ▲             │  /api/voice-meal │              │
        │             │  /api/lookup-code│              ▼
        │             └──────────────────┘    ┌────────────────────┐
        │                       │              │   Vertex AI        │
        │                       ▼              │   (fallback)       │
        │             ┌──────────────────┐    └────────────────────┘
        │             │  DuckDB ▸ OFF    │
        │             │  Parquet (2.2M)  │
        │             │  + MiniLM ONNX   │
        │             └──────────────────┘
        │
        └─── Dexie / IndexedDB (meals, water, weights, recipes, recaps, notes, settings)
```

## Deployment

- Vercel-ready. Set `GEMINI_API_KEY` in Project → Settings → Environment Variables.
- The OFF parquet is gitignored (~235 MB, exceeds Vercel's serverless bundle cap). The deployed app uses the lite JSON + remote OFF API path automatically.
- For full-feature deployment, host on Fly.io / Railway / a VPS with persistent disk.

## License

MIT
