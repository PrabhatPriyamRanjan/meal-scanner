---
name: run-meal-scanner
description: Build, run, and screenshot the Plate IQ meal-scanner web app (Next.js 14). Use when asked to start the dev server, take a screenshot, smoke-test /api/analyze, run the OFF ETL, or test changes locally.
---

Plate IQ is a Next.js 14 (App Router, TS, Tailwind) meal-scanner that sends a
food photo to Gemini, runs a two-pass detect → critique extraction, looks up
nutrients in OpenFoodFacts (DuckDB on Parquet, or an embedded JSON fallback),
and renders an editable per-item breakdown.

**All paths below are relative to the project root.**

## Prerequisites

```bash
node --version    # expect ≥ 20  (we tested on v25.9.0)
npm --version     # expect ≥ 10
```

The OFF CSV (`en.openfoodfacts.org.products.csv`, ~11 GB) is needed only if
you want full nutrient coverage. Without it the app runs in
`NUTRITION_SKIP_OFF=1` mode and falls back to Gemini-direct estimates.

## Setup

```bash
cd "/Users/priyam/Downloads/Stuffs/Projects/Meal Scanner"
npm install --no-audit --no-fund            # ~90s, builds duckdb native binding
cp .env.local.example .env.local            # then fill GEMINI_API_KEY
```

`.env.local` minimum:
```
GEMINI_API_KEY=AIzaSy...
VERTEX_PROJECT_ID=amw-dna-coe-working-ds-dev
VERTEX_LOCATION=us-central1
NUTRITION_SKIP_OFF=1   # set to 0 once you've run the ETL
```

## Build the OFF nutrient index (optional)

Streams 11 GB CSV → cleaned Parquet + tiny lite JSON. **One-time, ~15–25 min** on
a laptop. Drop counts logged to `data/off/etl-report.json`.

```bash
# Smoke first (200k rows, ~60s):
npm run etl:off:sample

# Full file:
OFF_CSV="$PWD/en.openfoodfacts.org.products.csv" npm run etl:off
```

Outputs:
- `data/off/products.parquet` — full cleaned product set (~500 MB–1 GB)
- `data/off/name_index.parquet` — name + tokens for fuzzy match
- `public/data/off-lite.json` — top ~12k generic items (~3 MB, ships to Vercel)
- `data/off/etl-report.json` — audit: rows read, drops by reason, dropped column list

The lookup adapter picks a backend automatically:
- parquet present → `parquet` (DuckDB) — local dev / self-host
- only lite present → `lite` — Vercel free tier
- `SUPABASE_URL` set → `supabase` — Vercel + paid tier

## Run (agent path) — what to use to drive the app

The driver here is **`curl` against `/api/analyze`**. There's no custom REPL
because the app is request/response.

```bash
# 1. start dev server in the background
npm run dev > /tmp/plateiq.log 2>&1 &
PLATEIQ_PID=$!

# 2. wait for it to be ready
for i in {1..15}; do curl -s -o /dev/null http://localhost:3000/ && break; sleep 1; done

# 3. fetch a sample meal photo
curl -sL -o /tmp/meal.jpg \
  "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=900&q=80"

# 4. POST it to /api/analyze (multipart form)
curl -sS -X POST http://localhost:3000/api/analyze \
  -F "image=@/tmp/meal.jpg" -o /tmp/analyze.json -w "HTTP %{http_code}\n"

# 5. inspect
python3 -c "
import json; d = json.load(open('/tmp/analyze.json'))
print('ok=', d['ok'], '  kcal=', round(d['totals']['kcal']),
      '  items=', len(d['items']),
      '  conf=', d['plate']['overall_confidence'])
for it in d['items'][:5]:
  print(' ', it['name'], round(it['estimated_grams']), 'g')"

# 6. shut down
kill $PLATEIQ_PID
```

**Page smoke-test:**
```bash
for p in / /scan /dashboard /settings /recipes /manifest.webmanifest; do
  printf '%-25s ' "$p"; curl -sS -o /dev/null -w "%{http_code}\n" http://localhost:3000$p
done
```

**Type-check (sanity):**
```bash
npx tsc --noEmit
```

## Run (human path)

```bash
npm run dev   # opens on http://localhost:3000
```
Open `/scan`, upload a meal photo, click "Analyze plate." First analysis takes
~60–90 s (two Gemini calls). Edit grams inline; click "Log to today" to save
to IndexedDB and view in `/dashboard`.

## Gotchas

- **Gemini model name drifts.** The SDK errors with a 404 on
  `gemini-2.0-flash-exp` against `v1beta`. We use `gemini-2.5-flash` — override
  with `GEMINI_MODEL=...` if Google ages it out. List available models:
  ```bash
  curl -s "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY" \
    | python3 -c "import sys,json;[print(m['name']) for m in json.load(sys.stdin)['models']]"
  ```
- **Sodium / mineral units are easy to get wrong.** OFF stores them as **g per 100 g**;
  USDA-style tools (and Gemini's direct estimates) use **mg per 100 g**. Our compose
  layer multiplies by 1000 assuming the OFF format. The Gemini fallback in
  `app/api/analyze/route.ts` divides mg→g before storing, so totals come out
  right (~400 mg sodium for a salad bowl, not 400 g).
- **First analyze call can take 60–90 s.** Two Gemini calls (detect + critique)
  in series on a 900px JPEG. Don't kill it.
- **DuckDB native binding rebuilds on `npm install`.** ~30 s. If it fails
  (Apple Silicon Python toolchain issues are common), the lite-JSON backend
  still works without it.
- **Vercel free tier**: 50 MB function bundle. Don't deploy `data/off/products.parquet`
  — keep `NUTRITION_SKIP_OFF=1` and let the app use `public/data/off-lite.json`.
  `next.config.mjs` excludes `duckdb` and `@google-cloud/vertexai` from the bundle
  via `serverComponentsExternalPackages`.
- **Dev server hard-codes port 3000** in `package.json` (`next dev -p 3000`). The
  `PORT` env var is ignored.
- **Image cap is 8 MB.** Bigger uploads return 413.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `404 Not Found ... gemini-2.0-flash-exp not found` | Set `GEMINI_MODEL=gemini-2.5-flash` in `.env.local`. |
| `GEMINI_API_KEY not set` | Fill `.env.local`. Restart `npm run dev`. |
| `Nutrition database not loaded` warning in response | Expected without ETL. Run `npm run etl:off`, or accept Gemini-direct estimates. |
| Sodium values look like 80 000 mg per item | You're on an older build — the route's mg→g conversion was added; pull latest. |
| `npm install` fails on `duckdb` | macOS: `xcode-select --install`; Linux: `apt-get install build-essential python3`. The app still runs without duckdb if you only use the lite backend. |
| `serviceWorker` not registering | SW only registers under HTTPS or `localhost`. Check console. |
| Analyze hangs >2 min | Likely Gemini quota or network. Check `/tmp/plateiq.log` for `RESOURCE_EXHAUSTED` — that triggers Vertex fallback automatically if `VERTEX_PROJECT_ID` is set with valid creds. |

## What's verified to work

This skill was authored after running the full path on macOS (Darwin 25.4):

- `npm install` (250+ packages, duckdb compiled cleanly)
- `npx tsc --noEmit` (zero errors)
- `npm run dev` → all 5 pages 200 OK
- `POST /api/analyze` with a 138 KB Unsplash meal photo →
  - HTTP 200, 11 items detected (tofu, edamame, corn, cucumber, red cabbage,
    cherry tomatoes, hard-boiled egg, lettuce, …)
  - 889 kcal total (628–1175 kcal confidence band)
  - Sodium 392 mg total (sane)
  - Two-pass critique correctly upped the tofu estimate from 120 g → 180 g
  - Plate confidence 0.95
