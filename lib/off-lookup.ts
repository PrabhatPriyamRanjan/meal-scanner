// OpenFoodFacts lookup with three swappable backends:
//
//   1. "parquet"   — local DuckDB over data/off/products.parquet  (dev / self-host)
//   2. "lite"      — public/data/off-lite.json (~3 MB, ships with Vercel build)
//   3. "supabase"  — Supabase Postgres w/ pg_trgm  (Vercel + paid plan)
//
// Selection: env OFF_BACKEND, else auto:
//   - parquet file exists  → "parquet"
//   - lite json exists     → "lite"
//   - SUPABASE_URL set     → "supabase"
//   - else                 → null (caller falls back to gemini-estimate)

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FoodMatch, Per100g } from "./types";
import { normalizeName, similarity } from "./normalize";

type Backend = "parquet" | "lite" | "supabase" | null;

const ROOT = process.cwd();
const PARQUET_PATH = process.env.OFF_PARQUET || join(ROOT, "data", "off", "products.parquet");
const LITE_PATH = join(ROOT, "public", "data", "off-lite.json");

function chooseBackend(): Backend {
  if (process.env.NUTRITION_SKIP_OFF === "1") return null;
  const forced = process.env.OFF_BACKEND as Backend | undefined;
  if (forced) return forced;
  if (existsSync(PARQUET_PATH)) return "parquet";
  if (existsSync(LITE_PATH)) return "lite";
  if (process.env.SUPABASE_URL) return "supabase";
  return null;
}

// Lazy-evaluated: we DON'T snapshot at module load, because the ETL may have
// landed the parquet *after* a hot-reload imported this module. Each call
// re-checks until a backend is found, then caches it.
let _offBackend: Backend | undefined = undefined;
function getOffBackend(): Backend {
  if (_offBackend === undefined || _offBackend === null) {
    _offBackend = chooseBackend();
  }
  return _offBackend;
}

// ---- LITE BACKEND ----------------------------------------------------------
let liteCache: Array<Per100g & { name_norm: string; product_name: string; brands: string | null; nutriscore_grade: string | null; nova_group: number | null }> | null = null;

function loadLite() {
  if (liteCache) return liteCache;
  if (!existsSync(LITE_PATH)) {
    liteCache = [];
    return liteCache;
  }
  const raw = JSON.parse(readFileSync(LITE_PATH, "utf8"));
  liteCache = raw.items;
  return liteCache!;
}

async function lookupLite(query: string, limit = 5, scoreAgainst?: string): Promise<FoodMatch[]> {
  const items = loadLite();
  const q = normalizeName(query);
  const orig = scoreAgainst ?? query;
  const scored: { item: typeof items[number]; s: number }[] = [];
  for (const it of items) {
    // Match using broadened key, but SCORE using the original query so we don't
    // reward 1-token candidates that only happen to match the broaden tail.
    if (!it.name_norm.includes(q)) continue;
    const s = similarity(orig, it.name_norm);
    if (s > 0.35) scored.push({ item: it, s });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map(({ item, s }) => ({
    product_name: item.product_name,
    brands: item.brands,
    nutriscore_grade: item.nutriscore_grade,
    nova_group: item.nova_group,
    kcal_100g: item.kcal_100g, proteins_100g: item.proteins_100g,
    carbohydrates_100g: item.carbohydrates_100g, sugars_100g: item.sugars_100g,
    fat_100g: item.fat_100g, sat_fat_100g: item.sat_fat_100g,
    trans_fat_100g: (item as any).trans_fat_100g ?? null,
    fiber_100g: item.fiber_100g, salt_100g: (item as any).salt_100g ?? null,
    sodium_100g: item.sodium_100g, cholesterol_100g: (item as any).cholesterol_100g ?? null,
    calcium_100g: item.calcium_100g, iron_100g: item.iron_100g,
    magnesium_100g: (item as any).magnesium_100g ?? null,
    potassium_100g: item.potassium_100g,
    zinc_100g: (item as any).zinc_100g ?? null,
    vit_a_100g: (item as any).vit_a_100g ?? null,
    vit_c_100g: item.vit_c_100g,
    vit_d_100g: (item as any).vit_d_100g ?? null,
    vit_e_100g: (item as any).vit_e_100g ?? null,
    vit_b6_100g: (item as any).vit_b6_100g ?? null,
    vit_b12_100g: (item as any).vit_b12_100g ?? null,
    folates_100g: (item as any).folates_100g ?? null,
    source: "off-lite",
    matchScore: s,
  }));
}

// ---- PARQUET BACKEND -------------------------------------------------------
// Lazy-loaded so 'duckdb' isn't required at runtime on Vercel.
let _duck: any = null;
async function getDuck() {
  if (_duck) return _duck;
  const mod = await import("duckdb");
  const db = new mod.default.Database(":memory:");
  const conn = db.connect();
  await new Promise<void>((res, rej) =>
    conn.run(`CREATE VIEW products AS SELECT * FROM read_parquet('${PARQUET_PATH.replace(/'/g, "''")}')`,
      (e: any) => (e ? rej(e) : res())));
  _duck = { db, conn };
  return _duck;
}

// scoreAgainst is the ORIGINAL user query. `query` is the (possibly broadened)
// SQL key. We must score candidates against the original — otherwise broadening
// "red cabbage" → "red" lets a one-token row "Red" score 1.0 against "red"
// even though the user asked for "red cabbage".
async function lookupParquet(query: string, limit = 5, scoreAgainst?: string): Promise<FoodMatch[]> {
  const { conn } = await getDuck();
  const q = normalizeName(query).replace(/'/g, "''");
  const orig = scoreAgainst ?? query;
  // Pre-filter with substring/trigram-ish prefix; refine with JS similarity for top-K.
  // Prefer generic foods (no brand) and shorter names — when a user says "tofu"
  // we want the row "Tofu" to win over "Marinated Tofu Cubes (Brand X)".
  const sql = `
    SELECT product_name, brands, nutriscore_grade, nova_group, name_norm,
           kcal_100g, proteins_100g, carbohydrates_100g, sugars_100g, fat_100g,
           sat_fat_100g, trans_fat_100g, fiber_100g, salt_100g, sodium_100g, cholesterol_100g,
           calcium_100g, iron_100g, magnesium_100g, potassium_100g, zinc_100g,
           vit_a_100g, vit_c_100g, vit_d_100g, vit_e_100g, vit_b6_100g, vit_b12_100g, folates_100g,
           (CASE WHEN brand_norm IS NULL OR brand_norm = '' THEN 1 ELSE 0 END) AS is_generic,
           length(name_norm) AS nlen
      FROM products
     WHERE name_norm LIKE '%${q}%'
        OR name_norm LIKE '${q.split(" ")[0] ?? ""}%'
     ORDER BY is_generic DESC, nlen ASC
     LIMIT 300
  `;
  const rows: any[] = await new Promise((res, rej) =>
    conn.all(sql, (err: any, r: any[]) => (err ? rej(err) : res(r))));
  const scored = rows.map((r) => ({ r, s: similarity(orig, r.name_norm) }));
  scored.sort((a, b) => b.s - a.s);
  // DuckDB returns BIGINT/HUGEINT as JS BigInt — JSON.stringify can't serialize
  // those, so coerce numeric fields to plain numbers before they leave this layer.
  const num = (v: any) => (typeof v === "bigint" ? Number(v) : v ?? null);
  return scored.slice(0, limit).map(({ r, s }) => ({
    product_name: r.product_name, brands: r.brands,
    nutriscore_grade: r.nutriscore_grade, nova_group: num(r.nova_group),
    kcal_100g: num(r.kcal_100g), proteins_100g: num(r.proteins_100g),
    carbohydrates_100g: num(r.carbohydrates_100g), sugars_100g: num(r.sugars_100g),
    fat_100g: num(r.fat_100g), sat_fat_100g: num(r.sat_fat_100g), trans_fat_100g: num(r.trans_fat_100g),
    fiber_100g: num(r.fiber_100g), salt_100g: num(r.salt_100g), sodium_100g: num(r.sodium_100g),
    cholesterol_100g: num(r.cholesterol_100g),
    calcium_100g: num(r.calcium_100g), iron_100g: num(r.iron_100g), magnesium_100g: num(r.magnesium_100g),
    potassium_100g: num(r.potassium_100g), zinc_100g: num(r.zinc_100g),
    vit_a_100g: num(r.vit_a_100g), vit_c_100g: num(r.vit_c_100g), vit_d_100g: num(r.vit_d_100g),
    vit_e_100g: num(r.vit_e_100g), vit_b6_100g: num(r.vit_b6_100g), vit_b12_100g: num(r.vit_b12_100g),
    folates_100g: num(r.folates_100g),
    source: "off-parquet" as const,
    matchScore: s,
  }));
}

// ---- SUPABASE BACKEND (stub — wire up when SUPABASE_URL is set) ------------
async function lookupSupabase(query: string, limit = 5): Promise<FoodMatch[]> {
  // The expected schema: a `products` table mirroring our parquet, with a
  // `name_norm` text column and a GIN trigram index. We use the REST API so
  // we don't pull the supabase-js dependency unless someone actually opts in.
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const q = normalizeName(query);
  const r = await fetch(
    `${url}/rest/v1/rpc/match_products`,
    {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ q, k: limit }),
    }
  );
  if (!r.ok) return [];
  const rows: any[] = await r.json();
  return rows.map((r) => ({ ...(r as any), source: "off-supabase", matchScore: r.match_score ?? 0.6 }));
}

// ---- public API ------------------------------------------------------------
async function lookupRaw(query: string, limit = 5, scoreAgainst?: string): Promise<FoodMatch[]> {
  const b = getOffBackend();
  if (b === "parquet") return lookupParquet(query, limit, scoreAgainst);
  if (b === "lite") return lookupLite(query, limit, scoreAgainst);
  if (b === "supabase") return lookupSupabase(query, limit);
  return [];
}

// Strip preparation/modifier words to broaden a query. Order matters — these
// are stripped one at a time so we get successively more general queries.
const COOK_WORDS = [
  "grilled","baked","roasted","fried","pan","deep","steamed","boiled","poached",
  "sauteed","sautéed","seared","raw","cooked","mashed","sliced","diced","chopped",
  "shredded","whipped","fresh","frozen","canned","dried","smoked","cured","stewed",
  "braised","blanched","toasted","crispy","tender","melted","cured",
  "halved","cubed","minced","whole","ground","creamed","fluffy","crunchy"
];
function broaden(q: string): string[] {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = new Set<string>([tokens.join(" ")]);
  // Drop trailing prep words: "chicken breast grilled" → "chicken breast".
  let cur = [...tokens];
  while (cur.length > 1 && COOK_WORDS.includes(cur[cur.length - 1])) {
    cur.pop();
    out.add(cur.join(" "));
  }
  // Drop ALL prep words anywhere.
  const noPrep = tokens.filter((t) => !COOK_WORDS.includes(t));
  if (noPrep.length) out.add(noPrep.join(" "));
  // Final fallback: just the head noun (last 1–2 tokens after prep removal).
  if (noPrep.length >= 2) out.add(noPrep.slice(-2).join(" "));
  if (noPrep.length >= 1) out.add(noPrep.slice(-1).join(" "));
  return [...out];
}

// Process-local LRU cache (no infra). Survives within one warm lambda or one
// dev session. Identical queries hit the same nutrient row in <1 ms.
const CACHE_MAX = 500;
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { ts: number; matches: FoodMatch[] }>();
function cacheGet(k: string): FoodMatch[] | null {
  const v = cache.get(k);
  if (!v) return null;
  if (Date.now() - v.ts > CACHE_TTL_MS) { cache.delete(k); return null; }
  // refresh order
  cache.delete(k); cache.set(k, v);
  return v.matches;
}
function cacheSet(k: string, matches: FoodMatch[]) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(k, { ts: Date.now(), matches });
}

// Threshold that constitutes a "good enough" Parquet match. Below this we
// keep broadening, and ultimately fall through to the LLM in the route.
const MATCH_OK_THRESHOLD = 0.55;

export type LookupResult = {
  match: FoodMatch | null;
  candidates: FoodMatch[];   // top-K we considered (for debugging)
  triedQueries: string[];    // every variant we tried before settling
  fromCache: boolean;
};

export async function lookupFood(query: string, limit = 5): Promise<LookupResult> {
  const cached = cacheGet(query);
  if (cached) {
    return { match: cached[0] ?? null, candidates: cached, triedQueries: [query], fromCache: true };
  }
  const queries = broaden(query);
  const tried: string[] = [];
  let best: FoodMatch[] = [];
  for (const q of queries) {
    tried.push(q);
    // Pass the ORIGINAL user query as scoreAgainst so broadened SQL keys
    // ("red" from "red cabbage") still get scored against the full name.
    const r = await lookupRaw(q, limit, query);
    if (r.length === 0) continue;
    if ((r[0].matchScore ?? 0) > (best[0]?.matchScore ?? 0)) best = r;
    if ((r[0].matchScore ?? 0) >= MATCH_OK_THRESHOLD) break;
  }
  cacheSet(query, best);
  const top = best[0];
  return {
    match: top && top.matchScore >= MATCH_OK_THRESHOLD ? top : null,
    candidates: best,
    triedQueries: tried,
    fromCache: false,
  };
}

export function backendName(): Backend {
  return getOffBackend();
}

// Barcode lookup. Only the parquet backend preserves the `code` column today;
// the lite JSON drops it to keep the bundle small, and the Supabase variant is
// project-specific. We return null when the backend can't answer so the caller
// can decide whether to fall back to a remote OFF API call.
export async function lookupByCode(code: string): Promise<FoodMatch | null> {
  const cleaned = code.replace(/\D+/g, "");
  if (!cleaned) return null;
  const b = getOffBackend();
  if (b !== "parquet") return null;
  const { conn } = await getDuck();
  const sql = `
    SELECT product_name, brands, nutriscore_grade, nova_group,
           kcal_100g, proteins_100g, carbohydrates_100g, sugars_100g, fat_100g,
           sat_fat_100g, trans_fat_100g, fiber_100g, salt_100g, sodium_100g, cholesterol_100g,
           calcium_100g, iron_100g, magnesium_100g, potassium_100g, zinc_100g,
           vit_a_100g, vit_c_100g, vit_d_100g, vit_e_100g, vit_b6_100g, vit_b12_100g, folates_100g
      FROM products
     WHERE code = '${cleaned.replace(/'/g, "''")}'
     LIMIT 1
  `;
  const rows: any[] = await new Promise((res, rej) =>
    conn.all(sql, (err: any, r: any[]) => (err ? rej(err) : res(r))));
  if (!rows.length) return null;
  const r = rows[0];
  const num = (v: any) => (typeof v === "bigint" ? Number(v) : v ?? null);
  return {
    product_name: r.product_name, brands: r.brands,
    nutriscore_grade: r.nutriscore_grade, nova_group: num(r.nova_group),
    kcal_100g: num(r.kcal_100g), proteins_100g: num(r.proteins_100g),
    carbohydrates_100g: num(r.carbohydrates_100g), sugars_100g: num(r.sugars_100g),
    fat_100g: num(r.fat_100g), sat_fat_100g: num(r.sat_fat_100g), trans_fat_100g: num(r.trans_fat_100g),
    fiber_100g: num(r.fiber_100g), salt_100g: num(r.salt_100g), sodium_100g: num(r.sodium_100g),
    cholesterol_100g: num(r.cholesterol_100g),
    calcium_100g: num(r.calcium_100g), iron_100g: num(r.iron_100g), magnesium_100g: num(r.magnesium_100g),
    potassium_100g: num(r.potassium_100g), zinc_100g: num(r.zinc_100g),
    vit_a_100g: num(r.vit_a_100g), vit_c_100g: num(r.vit_c_100g), vit_d_100g: num(r.vit_d_100g),
    vit_e_100g: num(r.vit_e_100g), vit_b6_100g: num(r.vit_b6_100g), vit_b12_100g: num(r.vit_b12_100g),
    folates_100g: num(r.folates_100g),
    source: "off-parquet",
    matchScore: 1,
  };
}
