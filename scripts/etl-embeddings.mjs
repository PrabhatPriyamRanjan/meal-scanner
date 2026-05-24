#!/usr/bin/env node
/**
 * Build a semantic-search index for the OFF generic foods.
 *
 * In:  public/data/off-lite.json  (12k generic foods, already-cleaned)
 * Out: public/data/off-embeddings.bin   — Float32 matrix [N x DIM] (raw bytes)
 *      public/data/off-embeddings.json  — { dim, names, kcal, p, c, f, brand, version }
 *
 * Why two files: the names are tiny JSON, the vectors are dense floats.
 * Storing the matrix as raw Float32 (not JSON) saves ~4× disk and parses
 * in ~5 ms by `new Float32Array(buf.buffer)`.
 *
 * Embedding model: Xenova/all-MiniLM-L6-v2 (sentence-transformers, ONNX) —
 * runs locally in Node, no API quota, ~1 ms per item warm. We picked this
 * over Gemini because the free-tier embedding quotas (~150 RPM) made the
 * 12k run take >1h, and it'd require re-running on every db refresh.
 *
 * 384-dim, mean-pooled, L2-normalized at extract time.
 *
 * Usage: npm run etl:embed
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline, env } from "@xenova/transformers";

// Cache the ONNX model under public/data so it survives container resets.
env.cacheDir = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), ".cache", "transformers");

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const SRC = join(ROOT, "public", "data", "off-lite.json");
const OUT_BIN = join(ROOT, "public", "data", "off-embeddings.bin");
const OUT_META = join(ROOT, "public", "data", "off-embeddings.json");
const MODEL = process.env.EMBED_MODEL || "Xenova/all-MiniLM-L6-v2";
const DIM = 384; // all-MiniLM-L6-v2 native dim

if (!existsSync(SRC)) {
  console.error(`✗ ${SRC} missing — run \`npm run etl:off\` first`);
  process.exit(1);
}

const lite = JSON.parse(readFileSync(SRC, "utf8")).items;
console.log(`• ${lite.length.toLocaleString()} foods to embed with ${MODEL}`);

// Short, semantically-rich descriptor per item. Adding the brand inline helps
// the embedder distinguish "tofu" from "Beyond Tofu Crumbles".
function descriptorFor(it) {
  const parts = [it.product_name];
  if (it.brands && it.brands.trim()) parts.push(`(${it.brands.split(",")[0].trim()})`);
  return parts.join(" ").slice(0, 200);
}

console.log("• loading model …");
const tLoad = Date.now();
const extract = await pipeline("feature-extraction", MODEL);
console.log(`  loaded in ${((Date.now() - tLoad) / 1000).toFixed(1)}s`);

const buf = new Float32Array(lite.length * DIM);
const names = new Array(lite.length);
const kcal = new Array(lite.length);
const p = new Array(lite.length), c = new Array(lite.length), f = new Array(lite.length);
const brand = new Array(lite.length);

const t0 = Date.now();
const BATCH = 32; // ONNX session batches well at 16-32

for (let i = 0; i < lite.length; i += BATCH) {
  const slice = lite.slice(i, i + BATCH);
  const texts = slice.map(descriptorFor);
  // Pass an array → the pipeline batches internally.
  const out = await extract(texts, { pooling: "mean", normalize: true });
  // out is a Tensor with dims [N, DIM]; .data is a Float32Array of length N*DIM.
  const data = out.data;
  for (let j = 0; j < slice.length; j++) {
    const it = slice[j];
    buf.set(data.subarray(j * DIM, (j + 1) * DIM), (i + j) * DIM);
    names[i + j] = it.product_name;
    kcal[i + j] = it.kcal_100g ?? null;
    p[i + j] = it.proteins_100g ?? null;
    c[i + j] = it.carbohydrates_100g ?? null;
    f[i + j] = it.fat_100g ?? null;
    brand[i + j] = it.brands ?? null;
  }
  if ((i / BATCH) % 10 === 0 || i + BATCH >= lite.length) {
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const rate = ((i + slice.length) / Math.max(0.1, (Date.now() - t0) / 1000)).toFixed(0);
    process.stdout.write(`  …${(i + slice.length).toLocaleString()} / ${lite.length.toLocaleString()}  ${sec}s  ${rate}/s    \r`);
  }
}
process.stdout.write("\n");

writeFileSync(OUT_BIN, Buffer.from(buf.buffer));
writeFileSync(OUT_META, JSON.stringify({
  version: 2,
  generatedAt: new Date().toISOString(),
  model: MODEL,
  dim: DIM,
  count: lite.length,
  names, kcal, p, c, f, brand,
}));

const mb = (buf.byteLength / 1024 / 1024).toFixed(1);
console.log(`✔ done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`  vectors : ${OUT_BIN} (${mb} MB · ${lite.length} × ${DIM} float32)`);
console.log(`  meta    : ${OUT_META}`);
