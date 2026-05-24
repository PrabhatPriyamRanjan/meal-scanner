// Typeahead suggestions over the OpenFoodFacts dataset.
//
// Uses whichever backend lookupFood already chose (parquet / lite / supabase).
// Designed to feel instant: prefix match is the fast path, token-overlap +
// rarity boosts surface generic foods ("apple", "rice") above branded SKUs.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Per100g } from "./types";
import { normalizeName, tokenize } from "./normalize";

const ROOT = process.cwd();
const PARQUET_PATH = process.env.OFF_PARQUET || join(ROOT, "data", "off", "products.parquet");
const LITE_PATH = join(ROOT, "public", "data", "off-lite.json");

export type Suggestion = {
  name: string;
  brand: string | null;
  kcal_100g: number | null;
  proteins_100g: number | null;
  carbohydrates_100g: number | null;
  fat_100g: number | null;
  source: "off-parquet" | "off-lite";
  score: number;
};

// ---- LITE in-memory ---------------------------------------------------------
type LiteRow = Per100g & {
  name_norm: string;
  product_name: string;
  brands: string | null;
};
let liteCache: LiteRow[] | null = null;
function loadLite(): LiteRow[] {
  if (liteCache) return liteCache;
  if (!existsSync(LITE_PATH)) {
    liteCache = [];
    return liteCache;
  }
  liteCache = JSON.parse(readFileSync(LITE_PATH, "utf8")).items as LiteRow[];
  return liteCache;
}

function suggestLite(q: string, limit: number): Suggestion[] {
  const items = loadLite();
  const qn = normalizeName(q);
  if (!qn) return [];
  const qtok = tokenize(qn);
  const out: Suggestion[] = [];
  for (const it of items) {
    const n = it.name_norm;
    let score = 0;
    if (n.startsWith(qn)) score = 1.0 - n.length / 200; // prefer shorter prefix-matches
    else if (n.includes(` ${qn}`) || n.includes(`${qn} `)) score = 0.85;
    else {
      // token overlap fallback — counts how many query tokens appear as a token in the name
      const ntok = new Set(n.split(" "));
      let hit = 0;
      for (const t of qtok) if (ntok.has(t)) hit++;
      if (hit > 0) score = 0.4 + 0.4 * (hit / qtok.length);
    }
    if (score > 0) {
      // Generic items (no brand) are usually what users want when typing "apple"
      if (!it.brands) score += 0.05;
      out.push({
        name: it.product_name, brand: it.brands ?? null,
        kcal_100g: it.kcal_100g, proteins_100g: it.proteins_100g,
        carbohydrates_100g: it.carbohydrates_100g, fat_100g: it.fat_100g,
        source: "off-lite", score,
      });
    }
    if (out.length > limit * 6) break; // we'll sort and cut, no need to scan further
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}

// ---- PARQUET via DuckDB -----------------------------------------------------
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

async function suggestParquet(q: string, limit: number): Promise<Suggestion[]> {
  const { conn } = await getDuck();
  const qn = normalizeName(q).replace(/'/g, "''");
  if (!qn) return [];
  // Two-stage: prefix wins outright; then token-anywhere fills the rest.
  const sql = `
    WITH prefix AS (
      SELECT product_name, brands, name_norm, kcal_100g, proteins_100g,
             carbohydrates_100g, fat_100g,
             1.0 - (length(name_norm) / 200.0) AS score,
             (CASE WHEN brands IS NULL OR brands = '' THEN 1 ELSE 0 END) AS is_generic
        FROM products
       WHERE name_norm LIKE '${qn}%'
       LIMIT ${limit * 4}
    ),
    contains AS (
      SELECT product_name, brands, name_norm, kcal_100g, proteins_100g,
             carbohydrates_100g, fat_100g,
             0.6 - (length(name_norm) / 400.0) AS score,
             (CASE WHEN brands IS NULL OR brands = '' THEN 1 ELSE 0 END) AS is_generic
        FROM products
       WHERE name_norm LIKE '%${qn}%'
         AND NOT (name_norm LIKE '${qn}%')
       LIMIT ${limit * 4}
    ),
    combined AS (
      SELECT * FROM prefix UNION ALL SELECT * FROM contains
    )
    SELECT * FROM combined
    ORDER BY is_generic DESC, score DESC
    LIMIT ${limit}
  `;
  const rows: any[] = await new Promise((res, rej) =>
    conn.all(sql, (err: any, r: any[]) => (err ? rej(err) : res(r))));
  const num = (v: any) => (typeof v === "bigint" ? Number(v) : (v ?? null));
  return rows.map((r: any) => ({
    name: r.product_name, brand: r.brands || null,
    kcal_100g: num(r.kcal_100g), proteins_100g: num(r.proteins_100g),
    carbohydrates_100g: num(r.carbohydrates_100g), fat_100g: num(r.fat_100g),
    source: "off-parquet", score: Number(r.score) || 0,
  }));
}

export async function suggestFood(query: string, limit = 10): Promise<Suggestion[]> {
  if (existsSync(PARQUET_PATH)) return suggestParquet(query, limit);
  if (existsSync(LITE_PATH)) return suggestLite(query, limit);
  return [];
}

export function suggestBackend(): "off-parquet" | "off-lite" | null {
  if (existsSync(PARQUET_PATH)) return "off-parquet";
  if (existsSync(LITE_PATH)) return "off-lite";
  return null;
}
