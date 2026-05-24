import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/recap
// Body: { stats: { ... } }
// Returns: { ok: true, summary, highlights[], fixes[] }
//
// We DON'T accept raw meal data — the client digests its IndexedDB into a
// compact stats blob first. This keeps PII off the wire and the prompt under
// 1 KB.

const SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "2-3 sentence friendly recap, second person ('you')." },
    highlights: { type: "array", items: { type: "string" }, description: "1-3 things the user did well." },
    fixes: { type: "array", items: { type: "string" }, description: "1-3 small, concrete suggestions for next week." },
  },
  required: ["summary", "highlights", "fixes"],
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const stats = body?.stats;
    if (!stats) return NextResponse.json({ ok: false, error: "stats required" }, { status: 400 });

    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      return NextResponse.json({
        ok: true,
        summary: deterministicSummary(stats),
        highlights: deterministicHighlights(stats),
        fixes: deterministicFixes(stats),
        source: "deterministic",
      });
    }

    try {
      const genai = new GoogleGenerativeAI(key);
      const model = genai.getGenerativeModel({
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: SCHEMA as any,
          temperature: 0.5,
        },
      });
      const prompt = `You are a friendly registered dietitian writing a weekly recap. Be specific, kind, and a little bit witty. Stay under 60 words for the summary. Don't preach.

User's last 7 days:
${JSON.stringify(stats, null, 2)}

Notes on the data shape: "moodCounts" tags how the user felt after meals (energized/satisfied/sluggish/still-hungry/neutral). "dayNotes" is short free-text per day — pull genuine signal from these (e.g. "stressed all week" → suggest a calm-meal swap). If a note mentions an event (workout, travel, illness), let it color the recap.

Write a short, encouraging recap. In "highlights" call out 1-3 wins (consistency, hitting a goal, variety, mood patterns). In "fixes" suggest 1-3 small concrete swaps for next week (e.g. "swap one fried meal for grilled to lower sat fat by ~5g/day"). Refer to numbers when helpful but don't list them all. Never quote a day-note verbatim — paraphrase.`;
      const r = await model.generateContent([{ text: prompt }]);
      const data = JSON.parse(r.response.text());
      return NextResponse.json({ ok: true, ...data, source: "gemini" });
    } catch (e: any) {
      // Quota / rate-limit / transient model errors → fall back to the
      // deterministic recap so the UI always shows something useful.
      const msg = String(e?.message ?? e);
      const recoverable = msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota") || msg.includes("rate-limit") || msg.includes("503") || msg.includes("UNAVAILABLE");
      if (!recoverable) throw e;
      console.warn(`[recap] gemini unavailable, using deterministic: ${msg.slice(0, 140)}`);
      return NextResponse.json({
        ok: true,
        summary: deterministicSummary(stats),
        highlights: deterministicHighlights(stats),
        fixes: deterministicFixes(stats),
        source: "deterministic-fallback",
        note: "AI quota reached — using a deterministic summary.",
      });
    }
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? "recap failed" }, { status: 500 });
  }
}

function deterministicSummary(s: any): string {
  const days = s.daysLogged ?? 0;
  const avg = Math.round(s.avgKcal ?? 0);
  return `You logged ${days} day${days === 1 ? "" : "s"} this week, averaging ${avg} kcal. Steady wins races — keep going.`;
}
function deterministicHighlights(s: any): string[] {
  const out: string[] = [];
  if ((s.daysLogged ?? 0) >= 5) out.push("Consistent logging — 5+ days hit.");
  if ((s.avgProtein ?? 0) >= 100) out.push(`Solid protein intake (${Math.round(s.avgProtein)}g/day avg).`);
  if ((s.avgFiber ?? 0) >= 25) out.push("Fiber goal met most days.");
  if (out.length === 0) out.push("You're in the loop — that's the hard part.");
  return out;
}
function deterministicFixes(s: any): string[] {
  const out: string[] = [];
  if ((s.avgFiber ?? 0) < 25) out.push("Aim for one more fruit or legume serving daily.");
  if ((s.avgSodium ?? 0) > 2300) out.push("Sodium is high — try one home-cooked swap.");
  if ((s.waterMl ?? 0) < 14000) out.push("Bump water by a glass per day.");
  if (out.length === 0) out.push("Try a new vegetable next week to vary micros.");
  return out;
}
