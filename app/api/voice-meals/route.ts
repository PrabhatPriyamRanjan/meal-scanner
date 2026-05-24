import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/voice-meals
// Body: { transcript: string }
// Returns: { ok: true, items: Array<{ name, query, grams }> }
//
// We let Gemini do the parsing + portion estimation so "I had a small bowl
// of oatmeal with a banana and coffee" becomes three structured rows. The
// client then resolves each `query` against /api/suggest so the user sees
// real picker rows with kcal/macros they can confirm.

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "user-facing label, e.g. 'oatmeal'" },
          query: { type: "string", description: "lowercase generic query for OFF/USDA lookup, 2-4 words" },
          grams: { type: "number", description: "estimated grams of food consumed" },
          confidence: { type: "number", description: "0..1 — how sure are you about the name + portion" },
        },
        required: ["name", "query", "grams"],
      },
    },
  },
  required: ["items"],
};

const PROMPT = `You are converting a casual voice description of a meal into a structured ingredient list. Output ONLY JSON matching the schema.

Rules:
- Each distinct food/drink → one item.
- Use a SHORT generic canonical_query suitable for a USDA/OFF lookup. Examples: "oats cooked", "banana raw", "chicken breast grilled", "coffee black", "white rice cooked", "olive oil".
- Estimate grams from the user's words. "small bowl" oats = 200g cooked, "a banana" = 120g, "a glass of milk" = 240g, "an egg" = 50g, "a slice of bread" = 35g, "cup of coffee" = 240g (drink). When the user gives an exact gram or ml, use it (1 ml ≈ 1 g for water-based liquids).
- If something is genuinely ambiguous, use a sensible default and lower confidence.
- Skip pure filler words ("just had", "for breakfast"). Skip non-food items.
- Confidence 0..1: be honest — generic foods 0.7-0.9, vague portions 0.4-0.6.

Description: """{TRANSCRIPT}"""`;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const transcript = String(body?.transcript || "").trim();
    if (!transcript) return NextResponse.json({ ok: false, error: "transcript required" }, { status: 400 });
    if (transcript.length > 1000) return NextResponse.json({ ok: false, error: "transcript too long" }, { status: 400 });

    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      // Without Gemini we fall back to a tiny rule-based splitter so the UI
      // still produces *something*. Each comma- or "and"-separated chunk →
      // one item with grams=100 and the chunk as the query.
      const chunks = transcript
        .toLowerCase()
        .split(/\s*(?:,|\band\b|\+|\bplus\b|\bwith\b)\s*/i)
        .map((c) => c.replace(/^(i\s+had|i\s+ate|just\s+had|for\s+\w+|breakfast|lunch|dinner|snack)\s*/i, "").trim())
        .filter((c) => c.length >= 2);
      const items = chunks.map((c) => ({ name: c, query: c, grams: 100, confidence: 0.3 }));
      return NextResponse.json({ ok: true, items, source: "rules" });
    }

    try {
      const genai = new GoogleGenerativeAI(key);
      const model = genai.getGenerativeModel({
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: SCHEMA as any,
          temperature: 0.2,
        },
      });
      const r = await model.generateContent([{ text: PROMPT.replace("{TRANSCRIPT}", transcript) }]);
      const data = JSON.parse(r.response.text());
      return NextResponse.json({ ok: true, items: data.items ?? [], source: "gemini" });
    } catch (e: any) {
      // Gemini quota/transient → fall back to the rule-based splitter so the
      // user can still log SOMETHING from their voice input.
      const msg = String(e?.message ?? e);
      const recoverable = msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota") || msg.includes("503") || msg.includes("UNAVAILABLE");
      if (!recoverable) throw e;
      const chunks = transcript
        .toLowerCase()
        .split(/\s*(?:,|\band\b|\+|\bplus\b|\bwith\b)\s*/i)
        .filter((c) => c.length >= 2);
      const items = chunks.map((c) => ({ name: c, query: c, grams: 100, confidence: 0.3 }));
      return NextResponse.json({ ok: true, items, source: "fallback", note: "AI quota reached — used rule-based parser." });
    }
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "voice parse failed" }, { status: 500 });
  }
}
