#!/usr/bin/env node
/**
 * OpenFoodFacts ETL.
 *
 * In:   en.openfoodfacts.org.products.csv  (~11 GB, TAB-separated, ~210 cols)
 * Out:  data/off/products.parquet           (cleaned, ~30 cols, dev/Supabase use)
 *       data/off/name_index.parquet         (lower-cased names + tokens)
 *       public/data/off-lite.json           (top ~10K foods, ships with Vercel build)
 *       data/off/etl-report.json            (drop counts, audit log)
 *
 * Cleaning rules (every drop is logged in etl-report.json):
 *   - require non-empty product_name
 *   - require non-null energy-kcal_100g (else nutrition is meaningless)
 *   - kcal must be in [0, 900]                  (highest food on earth ~900: pure fat)
 *   - macros (P/C/F) must be in [0, 100] g/100g
 *   - sum(P+C+F) <= 105 (with 5% slack for measurement error)
 *   - dedupe by (normalized_name + brand): keep the row with most filled nutrient fields
 *   - normalize names: trim, collapse spaces, ascii-fold, lower-case
 *   - clamp obvious unit errors: anything > 100 g per 100 g is dropped
 *
 * The original CSV is never modified. Parquet is lossless for what we keep,
 * but we explicitly drop ~180 columns we don't use (full list logged).
 *
 * Usage:
 *   npm run etl:off            # full file (~20 min, ~500MB-1GB output)
 *   npm run etl:off:sample     # first 200k rows (smoke, ~1 min)
 */
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import duckdb from "duckdb";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const CSV = process.env.OFF_CSV || join(ROOT, "en.openfoodfacts.org.products.csv");
const OUT_DIR = join(ROOT, "data", "off");
const PUB_DIR = join(ROOT, "public", "data");
const LIMIT = process.env.OFF_ETL_LIMIT ? Number(process.env.OFF_ETL_LIMIT) : Infinity;

if (!existsSync(CSV)) {
  console.error(`✗ CSV not found at ${CSV}`);
  console.error(`  Set OFF_CSV=/path/to/en.openfoodfacts.org.products.csv or place it at the repo root.`);
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(PUB_DIR, { recursive: true });

// --- columns we keep (everything else is dropped) -----------------------------
const KEEP_COLS = [
  "code",
  "product_name",
  "brands",
  "categories_tags",
  "countries_tags",
  "lang",
  "serving_size",
  "serving_quantity",
  "ingredients_text",
  "allergens_tags",
  "additives_n",
  "nutriscore_grade",
  "nova_group",
  "ecoscore_grade",
  // macros
  "energy-kcal_100g",
  "proteins_100g",
  "carbohydrates_100g",
  "sugars_100g",
  "fat_100g",
  "saturated-fat_100g",
  "trans-fat_100g",
  "fiber_100g",
  "salt_100g",
  "sodium_100g",
  "cholesterol_100g",
  // micros
  "calcium_100g",
  "iron_100g",
  "magnesium_100g",
  "potassium_100g",
  "zinc_100g",
  "vitamin-a_100g",
  "vitamin-c_100g",
  "vitamin-d_100g",
  "vitamin-e_100g",
  "vitamin-b6_100g",
  "vitamin-b12_100g",
  "folates_100g",
];

// final output column names (DuckDB-friendly: no dashes)
const RENAME = {
  "energy-kcal_100g": "kcal_100g",
  "saturated-fat_100g": "sat_fat_100g",
  "trans-fat_100g": "trans_fat_100g",
  "vitamin-a_100g": "vit_a_100g",
  "vitamin-c_100g": "vit_c_100g",
  "vitamin-d_100g": "vit_d_100g",
  "vitamin-e_100g": "vit_e_100g",
  "vitamin-b6_100g": "vit_b6_100g",
  "vitamin-b12_100g": "vit_b12_100g",
};

const renameOf = (k) => RENAME[k] ?? k;
const NUM_COLS = new Set(KEEP_COLS.filter((c) => c.endsWith("_100g") || c === "serving_quantity" || c === "additives_n" || c === "nova_group"));

// --- name normalization ------------------------------------------------------
const ASCII_FOLD = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
const normalizeName = (s) =>
  ASCII_FOLD(String(s ?? ""))
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// --- streaming TSV parser ----------------------------------------------------
async function* tsvRows(path) {
  const stream = createReadStream(path, { encoding: "utf8", highWaterMark: 1 << 20 });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  let header = null;
  for await (const line of rl) {
    if (header == null) {
      header = line.split("\t");
      continue;
    }
    if (!line) continue;
    const cells = line.split("\t");
    yield { header, cells };
  }
}

const stats = {
  startedAt: new Date().toISOString(),
  csv: CSV,
  rowsRead: 0,
  dropped: {
    no_name: 0,
    no_kcal: 0,
    kcal_out_of_range: 0,
    macro_out_of_range: 0,
    macro_sum_invalid: 0,
    duplicate: 0,
  },
  kept: 0,
  droppedColumns: [],
  finishedAt: null,
  durationSec: null,
};

// --- main pass: filter + clean + STREAM to NDJSON ----------------------------
//
// Memory note: dedup is delegated to DuckDB later. We do NOT hold rows in JS
// memory — the previous implementation built a 3M-entry Map and OOM'd around
// row 600k. Now we stream each cleaned row straight to NDJSON.
const NDJSON = join(OUT_DIR, "products.ndjson");
const fs = await import("node:fs/promises");
const fh = await fs.open(NDJSON, "w");
let droppedColumnsCaptured = false;
const t0 = Date.now();

const num = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Buffer writes into chunks of ~4 MB so we're not awaiting on every single line.
let writeBuf = "";
const FLUSH_AT = 4 * 1024 * 1024;
async function maybeFlush(force = false) {
  if (writeBuf.length >= FLUSH_AT || (force && writeBuf.length > 0)) {
    await fh.writeFile(writeBuf);
    writeBuf = "";
  }
}

for await (const { header, cells } of tsvRows(CSV)) {
  if (stats.rowsRead >= LIMIT) break;
  stats.rowsRead++;
  if (stats.rowsRead % 200_000 === 0) {
    const sec = (Date.now() - t0) / 1000;
    process.stdout.write(`  …read ${stats.rowsRead.toLocaleString()} rows  kept=${stats.kept.toLocaleString()}  ${sec.toFixed(0)}s\n`);
    await maybeFlush();
  }

  if (!droppedColumnsCaptured) {
    stats.droppedColumns = header.filter((c) => !KEEP_COLS.includes(c));
    droppedColumnsCaptured = true;
  }

  // build object only with columns we keep
  const row = {};
  for (const col of KEEP_COLS) {
    const idx = header.indexOf(col);
    let val = idx === -1 ? null : cells[idx];
    if (val === "" || val == null) val = null;
    if (val != null && NUM_COLS.has(col)) val = num(val);
    row[renameOf(col)] = val;
  }

  // -- cleaning gates --
  if (!row.product_name || String(row.product_name).trim().length < 2) {
    stats.dropped.no_name++;
    continue;
  }
  if (row.kcal_100g == null) {
    stats.dropped.no_kcal++;
    continue;
  }
  if (row.kcal_100g < 0 || row.kcal_100g > 900) {
    stats.dropped.kcal_out_of_range++;
    continue;
  }
  // macros sanity
  const p = row.proteins_100g ?? 0,
        c = row.carbohydrates_100g ?? 0,
        f = row.fat_100g ?? 0;
  if ([p, c, f].some((x) => x < 0 || x > 100)) {
    stats.dropped.macro_out_of_range++;
    continue;
  }
  if (p + c + f > 105) {
    stats.dropped.macro_sum_invalid++;
    continue;
  }
  // any per-100g column blowing past 100 g is a unit error → null it
  for (const k of Object.keys(row)) {
    if (k.endsWith("_100g") && k !== "kcal_100g" && typeof row[k] === "number" && row[k] > 100) {
      row[k] = null;
    }
  }

  // normalize name + brand
  const name = String(row.product_name).trim().replace(/\s+/g, " ");
  row.product_name = name;
  row.name_norm = normalizeName(name);
  row.brand_norm = row.brands ? normalizeName(String(row.brands).split(",")[0]) : null;

  writeBuf += JSON.stringify(row) + "\n";
  stats.kept++;
  if (writeBuf.length >= FLUSH_AT) await maybeFlush();
}
await maybeFlush(true);
await fh.close();

console.log(`✓ Stream pass done. kept=${stats.kept.toLocaleString()}  dropped=${JSON.stringify(stats.dropped)}`);

// --- DuckDB: NDJSON → Parquet (and name_index) -------------------------------
const PARQUET = join(OUT_DIR, "products.parquet");
const NAME_IDX = join(OUT_DIR, "name_index.parquet");

const db = new duckdb.Database(":memory:");
const conn = db.connect();
const run = (sql) => new Promise((res, rej) => conn.run(sql, (err) => (err ? rej(err) : res())));
const all = (sql) => new Promise((res, rej) => conn.all(sql, (err, r) => (err ? rej(err) : res(r))));

await run(`PRAGMA threads=4`);
console.log("• Loading NDJSON into DuckDB (raw)…");
await run(`CREATE TABLE products_raw AS SELECT * FROM read_json_auto('${NDJSON.replace(/'/g, "''")}', sample_size=-1)`);

const rawCount = await all(`SELECT count(*) AS n FROM products_raw`);
console.log(`  rows in DuckDB (pre-dedup): ${rawCount[0].n}`);

console.log("• Deduping by (name_norm, brand_norm) — keep richest row…");
// Per-row "richness" = count of non-null per-100g nutrient fields. Higher = more useful.
// We keep ONE winner per (name_norm, COALESCE(brand_norm,'')) group.
await run(`CREATE TABLE products AS
  WITH scored AS (
    SELECT *,
      ((kcal_100g IS NOT NULL)::INT + (proteins_100g IS NOT NULL)::INT +
       (carbohydrates_100g IS NOT NULL)::INT + (fat_100g IS NOT NULL)::INT +
       (fiber_100g IS NOT NULL)::INT + (sugars_100g IS NOT NULL)::INT +
       (sodium_100g IS NOT NULL)::INT + (calcium_100g IS NOT NULL)::INT +
       (iron_100g IS NOT NULL)::INT + (potassium_100g IS NOT NULL)::INT +
       (vit_c_100g IS NOT NULL)::INT + (sat_fat_100g IS NOT NULL)::INT
      ) AS filled
    FROM products_raw
  ),
  ranked AS (
    SELECT *, ROW_NUMBER() OVER (
      PARTITION BY name_norm, COALESCE(brand_norm, '')
      ORDER BY filled DESC, length(product_name) ASC
    ) AS rn
    FROM scored
  )
  SELECT * EXCLUDE (rn) FROM ranked WHERE rn = 1`);
const dedupCount = await all(`SELECT count(*) AS n FROM products`);
stats.dropped.duplicate = rawCount[0].n - dedupCount[0].n;
console.log(`  rows after dedup: ${dedupCount[0].n}  (dropped ${stats.dropped.duplicate} duplicates)`);
stats.kept = Number(dedupCount[0].n);
await run(`DROP TABLE products_raw`);

console.log("• Writing products.parquet (zstd, sorted by name_norm)…");
await run(`COPY (SELECT * EXCLUDE (filled) FROM products ORDER BY name_norm) TO '${PARQUET.replace(/'/g, "''")}'
           (FORMAT 'parquet', COMPRESSION 'zstd')`);

console.log("• Writing name_index.parquet…");
await run(`COPY (
  SELECT name_norm, brand_norm, code,
         regexp_split_to_array(name_norm,' ') AS tokens,
         length(name_norm) AS name_len
    FROM products
) TO '${NAME_IDX.replace(/'/g, "''")}' (FORMAT 'parquet', COMPRESSION 'zstd')`);

// --- lite JSON for Vercel (top-N by category coverage / popularity proxy) ----
console.log("• Writing public/data/off-lite.json (small embedded index)…");
const LITE = join(PUB_DIR, "off-lite.json");

// We score popularity by # of non-null nutrient fields and prefer rows with no brand
// (generic foods like "apple", "rice" beat branded SKUs in a generic photo lookup).
const lite = await all(`
  WITH scored AS (
    SELECT
      name_norm,
      product_name,
      brands,
      kcal_100g, proteins_100g, carbohydrates_100g, sugars_100g, fat_100g,
      sat_fat_100g, fiber_100g, sodium_100g,
      calcium_100g, iron_100g, potassium_100g, vit_c_100g,
      nutriscore_grade, nova_group,
      (CASE WHEN brand_norm IS NULL OR brand_norm = '' THEN 1 ELSE 0 END) AS is_generic,
      (
        (kcal_100g IS NOT NULL)::INT +
        (proteins_100g IS NOT NULL)::INT +
        (carbohydrates_100g IS NOT NULL)::INT +
        (fat_100g IS NOT NULL)::INT +
        (fiber_100g IS NOT NULL)::INT +
        (sugars_100g IS NOT NULL)::INT +
        (sodium_100g IS NOT NULL)::INT +
        (calcium_100g IS NOT NULL)::INT +
        (iron_100g IS NOT NULL)::INT +
        (potassium_100g IS NOT NULL)::INT
      ) AS filled
    FROM products
  )
  SELECT * FROM scored
  ORDER BY is_generic DESC, filled DESC, length(name_norm) ASC
  LIMIT 12000
`);

// DuckDB returns BIGINT/HUGEINT as JS BigInt — JSON.stringify can't serialize those.
// Coerce to plain numbers for our small lite-JSON shipment.
const liteCoerced = lite.map((row) => {
  const out = {};
  for (const k of Object.keys(row)) {
    const v = row[k];
    out[k] = typeof v === "bigint" ? Number(v) : v;
  }
  return out;
});
writeFileSync(LITE, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), items: liteCoerced }));

// --- report ------------------------------------------------------------------
stats.finishedAt = new Date().toISOString();
stats.durationSec = +((Date.now() - t0) / 1000).toFixed(1);
const REPORT = join(OUT_DIR, "etl-report.json");
writeFileSync(REPORT, JSON.stringify(stats, null, 2));

// remove NDJSON; we have the Parquet now
try { (await import("node:fs/promises")).unlink(NDJSON); } catch {}

console.log(`\n✔ done in ${stats.durationSec}s`);
console.log(`  full parquet : ${PARQUET}`);
console.log(`  name index   : ${NAME_IDX}`);
console.log(`  lite json    : ${LITE} (${(lite.length).toLocaleString()} items)`);
console.log(`  report       : ${REPORT}`);
