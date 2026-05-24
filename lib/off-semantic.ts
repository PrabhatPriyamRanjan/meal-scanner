// Semantic search over the generic-foods slice via MiniLM embeddings.
//
// Index: public/data/off-embeddings.bin   — Float32 [N x DIM], L2-normalized
//        public/data/off-embeddings.json  — names, kcal/macros, brand, dim, count
//
// Query path:
//   1. embed the query string locally via @xenova/transformers (~3 ms warm)
//   2. dot product against the entire matrix (12k × 384 floats ≈ 5 ms in JS)
//   3. take top-K
//
// We run the model in-process (Node) — same model used for the doc index, so
// query and doc vectors live in the same space. Cold start is ~3s while ONNX
// loads; warm is ~1ms/embed.
//
// We DON'T pre-allocate a worker or wasm — vanilla JS is fast enough at 12k.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const BIN = join(ROOT, "public", "data", "off-embeddings.bin");
const META = join(ROOT, "public", "data", "off-embeddings.json");

type Meta = {
  version: number;
  model: string;
  dim: number;
  count: number;
  names: string[];
  kcal: (number | null)[];
  p: (number | null)[];
  c: (number | null)[];
  f: (number | null)[];
  brand: (string | null)[];
};

let _matrix: Float32Array | null = null;
let _meta: Meta | null = null;

function load(): { matrix: Float32Array; meta: Meta } | null {
  if (_matrix && _meta) return { matrix: _matrix, meta: _meta };
  if (!existsSync(BIN) || !existsSync(META)) return null;
  _meta = JSON.parse(readFileSync(META, "utf8")) as Meta;
  const buf = readFileSync(BIN);
  // Slice the underlying buffer at the exact offset/length in case Node returns
  // a Buffer view into a larger pool — Float32Array needs an ArrayBuffer.
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  _matrix = new Float32Array(ab);
  if (_matrix.length !== _meta.count * _meta.dim) {
    console.warn(`[semantic] matrix size mismatch (${_matrix.length} vs ${_meta.count}×${_meta.dim})`);
  }
  return { matrix: _matrix, meta: _meta };
}

export function semanticReady(): boolean {
  return load() !== null;
}

// ---- query embedding (local MiniLM via @xenova/transformers) ---------------
// We dynamic-import the pipeline so the module's load cost is paid only when
// /api/suggest first hits — keeps `next dev` startup snappy. The pipeline is
// then cached for the lifetime of the process.
const QCACHE = new Map<string, Float32Array>();
const QCACHE_MAX = 200;

let _extract: any = null;
let _extractInit: Promise<any> | null = null;

async function getExtractor(model: string) {
  if (_extract) return _extract;
  if (!_extractInit) {
    _extractInit = (async () => {
      const { pipeline, env } = await import("@xenova/transformers");
      // Use the same on-disk cache as the ETL so we don't redownload.
      env.cacheDir = join(ROOT, ".cache", "transformers");
      _extract = await pipeline("feature-extraction", model);
      return _extract;
    })();
  }
  return _extractInit;
}

async function embedQuery(q: string, model: string, dim: number): Promise<Float32Array | null> {
  const key = q.toLowerCase().trim();
  const hit = QCACHE.get(key);
  if (hit) return hit;
  try {
    const extract = await getExtractor(model);
    const out = await extract(key, { pooling: "mean", normalize: true });
    // out.data is a Float32Array of length dim
    const v = new Float32Array(out.data.length === dim ? out.data : out.data.slice(0, dim));
    if (v.length !== dim) return null;
    if (QCACHE.size >= QCACHE_MAX) QCACHE.delete(QCACHE.keys().next().value as string);
    QCACHE.set(key, v);
    return v;
  } catch (e: any) {
    console.warn(`[semantic] embed query failed: ${e?.message ?? e}`);
    return null;
  }
}

export type SemanticHit = {
  name: string;
  brand: string | null;
  kcal_100g: number | null;
  proteins_100g: number | null;
  carbohydrates_100g: number | null;
  fat_100g: number | null;
  score: number; // cosine similarity, ~0..1
  index: number;
};

export async function semanticSearch(query: string, limit = 10): Promise<SemanticHit[]> {
  const ld = load();
  if (!ld || !query.trim()) return [];
  const { matrix, meta } = ld;
  const qv = await embedQuery(query, meta.model, meta.dim);
  if (!qv) return [];
  // Dot product against every row. Both sides are L2-normalized → cosine sim.
  // Linear scan is fine at 12k × 384 (~4.6 M ops, <10 ms).
  const N = meta.count, D = meta.dim;
  // top-K via simple insertion (K is small)
  const topIdx: number[] = [], topScore: number[] = [];
  for (let i = 0; i < N; i++) {
    const off = i * D;
    let s = 0;
    for (let k = 0; k < D; k++) s += matrix[off + k] * qv[k];
    if (topIdx.length < limit) {
      // insert keeping topScore sorted ascending so worst is at index 0
      let pos = 0;
      while (pos < topIdx.length && topScore[pos] < s) pos++;
      topIdx.splice(pos, 0, i);
      topScore.splice(pos, 0, s);
    } else if (s > topScore[0]) {
      // displace worst
      topIdx.shift(); topScore.shift();
      let pos = 0;
      while (pos < topIdx.length && topScore[pos] < s) pos++;
      topIdx.splice(pos, 0, i);
      topScore.splice(pos, 0, s);
    }
  }
  // currently ascending — reverse to descending
  const out: SemanticHit[] = [];
  for (let i = topIdx.length - 1; i >= 0; i--) {
    const idx = topIdx[i];
    out.push({
      name: meta.names[idx],
      brand: meta.brand[idx],
      kcal_100g: meta.kcal[idx],
      proteins_100g: meta.p[idx],
      carbohydrates_100g: meta.c[idx],
      fat_100g: meta.f[idx],
      score: topScore[i],
      index: idx,
    });
  }
  return out;
}
