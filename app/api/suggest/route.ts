import { NextRequest, NextResponse } from "next/server";
import { suggestFood, suggestBackend, type Suggestion } from "@/lib/off-suggest";
import { semanticSearch, semanticReady } from "@/lib/off-semantic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/suggest?q=app&limit=10[&mode=lexical|semantic|hybrid]
//
// Default is hybrid: we run lexical (substring/prefix over the full 2.2M-row
// parquet) AND semantic (cosine over 12k embedded generics) in parallel, then
// merge with lexical-first (it's more precise on exact terms) and dedupe.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit") || 10)));
  const mode = (url.searchParams.get("mode") || "hybrid") as "lexical" | "semantic" | "hybrid";
  if (!q || q.length < 2) {
    return NextResponse.json({ ok: true, items: [], backend: suggestBackend(), semantic: semanticReady() });
  }
  try {
    const wantLex = mode !== "semantic";
    const wantSem = mode !== "lexical" && semanticReady();
    const [lex, sem] = await Promise.all([
      wantLex ? suggestFood(q, limit) : Promise.resolve([] as Suggestion[]),
      wantSem ? semanticSearch(q, limit) : Promise.resolve([]),
    ]);
    // Merge: lexical first, then semantic-only entries that aren't already there.
    // Tag each result so the UI can show "exact" vs "similar" pills.
    const seen = new Set(lex.map((x) => x.name.toLowerCase().trim()));
    const items: Array<Suggestion & { kind: "lexical" | "semantic" }> = lex.map((x) => ({ ...x, kind: "lexical" }));
    for (const s of sem) {
      const k = s.name.toLowerCase().trim();
      if (seen.has(k)) continue;
      // Only surface decent semantic matches. MiniLM is English-centric, so
      // cross-lingual queries (rajma, paneer) often peak at ~0.5 — below 0.45
      // is mostly noise. Above 0.6 is a strong "actually means the same thing".
      if (s.score < 0.45) continue;
      items.push({
        name: s.name, brand: s.brand,
        kcal_100g: s.kcal_100g, proteins_100g: s.proteins_100g,
        carbohydrates_100g: s.carbohydrates_100g, fat_100g: s.fat_100g,
        source: "off-lite", score: s.score,
        kind: "semantic",
      });
      seen.add(k);
      if (items.length >= limit) break;
    }
    return NextResponse.json({
      ok: true,
      items: items.slice(0, limit),
      backend: suggestBackend(),
      semantic: semanticReady(),
      mode,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "suggest failed" }, { status: 500 });
  }
}
