import { NextRequest, NextResponse } from "next/server";
import { lookupByCode } from "@/lib/off-lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/lookup-code?code=3017620422003
// Resolves a barcode (EAN-8/13, UPC-A) against the local OFF parquet. Falls
// back to OFF's public REST API when the local DB has no row — that endpoint
// is open and supports CORS, so a single curl-equivalent fetch is fine.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = (url.searchParams.get("code") || "").trim();
  if (!code) return NextResponse.json({ ok: false, error: "missing code" }, { status: 400 });

  try {
    const local = await lookupByCode(code);
    if (local) return NextResponse.json({ ok: true, match: local, source: "local" });

    // Remote fallback — OFF public API. Best-effort; we tolerate failures.
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`, {
      headers: { "User-Agent": "PlateIQ/1.0 (local meal tracker)" },
      cache: "no-store",
    });
    if (!r.ok) return NextResponse.json({ ok: true, match: null, source: "none" });
    const j: any = await r.json();
    if (!j || j.status !== 1 || !j.product) {
      return NextResponse.json({ ok: true, match: null, source: "none" });
    }
    const p = j.product;
    const n = p.nutriments || {};
    const num = (v: any) => (v === undefined || v === null || v === "" ? null : Number(v));
    return NextResponse.json({
      ok: true,
      source: "remote",
      match: {
        product_name: p.product_name || p.generic_name || code,
        brands: p.brands || null,
        nutriscore_grade: p.nutriscore_grade || null,
        nova_group: num(p.nova_group),
        kcal_100g: num(n["energy-kcal_100g"] ?? n.energy_kcal_100g),
        proteins_100g: num(n.proteins_100g),
        carbohydrates_100g: num(n.carbohydrates_100g),
        sugars_100g: num(n.sugars_100g),
        fat_100g: num(n.fat_100g),
        sat_fat_100g: num(n["saturated-fat_100g"]),
        trans_fat_100g: num(n["trans-fat_100g"]),
        fiber_100g: num(n.fiber_100g),
        salt_100g: num(n.salt_100g),
        sodium_100g: num(n.sodium_100g),
        cholesterol_100g: num(n.cholesterol_100g),
        calcium_100g: num(n.calcium_100g),
        iron_100g: num(n.iron_100g),
        magnesium_100g: num(n.magnesium_100g),
        potassium_100g: num(n.potassium_100g),
        zinc_100g: num(n.zinc_100g),
        vit_a_100g: num(n["vitamin-a_100g"]),
        vit_c_100g: num(n["vitamin-c_100g"]),
        vit_d_100g: num(n["vitamin-d_100g"]),
        vit_e_100g: num(n["vitamin-e_100g"]),
        vit_b6_100g: num(n["vitamin-b6_100g"]),
        vit_b12_100g: num(n["vitamin-b12_100g"]),
        folates_100g: num(n.folates_100g ?? n["vitamin-b9_100g"]),
        source: "off-remote",
        matchScore: 1,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "lookup failed" }, { status: 500 });
  }
}
