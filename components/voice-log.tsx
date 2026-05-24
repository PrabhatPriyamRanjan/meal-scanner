"use client";
// Voice meal logging: tap mic → speak ("oatmeal, banana, coffee") → AI parses
// it into structured rows → each row resolved against /api/suggest → user
// confirms grams → save as a single manual meal.
//
// Design: same overall shape as BarcodeScanner — modal, phased state machine,
// graceful fallback when Web Speech API is unavailable (we then accept a
// typed transcript instead of dictation).

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mic, MicOff, X, Loader2, Plus, AlertTriangle, Trash2, Sparkles, Type } from "lucide-react";
import { saveManualMeal } from "@/lib/store";
import type { FoodMatch } from "@/lib/types";

type Phase = "idle" | "listening" | "parsing" | "resolving" | "review" | "error";

type ParsedItem = {
  name: string;
  query: string;
  grams: number;
  confidence?: number;
};
type ResolvedItem = ParsedItem & { match: FoodMatch | null; resolveError?: string };

export function VoiceLog({ onLogged }: { onLogged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [items, setItems] = useState<ResolvedItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setSupported(!!SR);
  }, []);

  function startListening() {
    setError(null); setTranscript(""); setInterim(""); setItems([]);
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setPhase("idle"); return; }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    rec.onresult = (e: any) => {
      let final = "";
      let inter = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else inter += r[0].transcript;
      }
      if (final) setTranscript((prev) => (prev + " " + final).trim());
      setInterim(inter);
    };
    rec.onerror = (e: any) => {
      setError(e?.error || "Speech recognition error");
      setPhase("error");
    };
    rec.onend = () => {
      // If we ended naturally and have nothing, just go back to idle.
      if (phase === "listening") setPhase("idle");
    };
    recognitionRef.current = rec;
    setPhase("listening");
    try { rec.start(); } catch (e: any) {
      setError(e?.message || "Could not start mic");
      setPhase("error");
    }
  }

  function stopListening() {
    try { recognitionRef.current?.stop(); } catch {}
    setInterim("");
    if (phase === "listening") setPhase("idle");
  }

  async function parseAndResolve(text: string) {
    if (!text.trim()) return;
    setPhase("parsing");
    setError(null);
    try {
      const r = await fetch("/api/voice-meals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transcript: text }) });
      const j = await r.json();
      if (!j.ok) { setError(j.error || "Parse failed"); setPhase("error"); return; }
      const parsed: ParsedItem[] = j.items ?? [];
      if (parsed.length === 0) { setError("Couldn't pick out any foods. Try again with simpler phrasing."); setPhase("error"); return; }
      setPhase("resolving");
      const resolved = await Promise.all(parsed.map(async (it) => {
        try {
          const sr = await fetch(`/api/suggest?q=${encodeURIComponent(it.query)}&limit=1`);
          const sj = await sr.json();
          const top = sj.ok && sj.items?.length ? sj.items[0] : null;
          if (!top) return { ...it, match: null, resolveError: "no DB match" } as ResolvedItem;
          const match: FoodMatch = {
            product_name: top.name, brands: top.brand,
            nutriscore_grade: null, nova_group: null,
            kcal_100g: top.kcal_100g, proteins_100g: top.proteins_100g,
            carbohydrates_100g: top.carbohydrates_100g, sugars_100g: null,
            fat_100g: top.fat_100g, sat_fat_100g: null, trans_fat_100g: null,
            fiber_100g: null, salt_100g: null, sodium_100g: null, cholesterol_100g: null,
            calcium_100g: null, iron_100g: null, magnesium_100g: null, potassium_100g: null,
            zinc_100g: null, vit_a_100g: null, vit_c_100g: null, vit_d_100g: null,
            vit_e_100g: null, vit_b6_100g: null, vit_b12_100g: null, folates_100g: null,
            source: top.source ?? "off-parquet", matchScore: top.score ?? 0.6,
          };
          return { ...it, match } as ResolvedItem;
        } catch (e: any) {
          return { ...it, match: null, resolveError: e?.message ?? "lookup failed" } as ResolvedItem;
        }
      }));
      setItems(resolved);
      setPhase("review");
    } catch (e: any) {
      setError(e?.message || "Parse failed");
      setPhase("error");
    }
  }

  async function logIt() {
    const usable = items.filter((it) => it.match);
    if (usable.length === 0) { setError("No items have a nutrition match. Edit and try again."); return; }
    await saveManualMeal({
      title: `Voice log (${usable.length})`,
      items: usable.map((it) => ({ match: it.match!, grams: Math.max(1, Math.round(it.grams)) })),
      meal_kind: undefined,
    });
    onLogged?.();
    closeAll();
  }

  function closeAll() {
    stopListening();
    setOpen(false); setPhase("idle"); setTranscript(""); setInterim(""); setItems([]); setError(null);
  }

  return (
    <>
      <button className="btn-ghost h-9 px-3 text-sm" onClick={() => { setOpen(true); }}>
        <Mic className="w-4 h-4" /> Voice log
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={(e) => { if (e.target === e.currentTarget) closeAll(); }}
          >
            <motion.div
              initial={{ y: 16, opacity: 0, scale: 0.97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 8, opacity: 0 }}
              className="card p-5 w-full max-w-lg"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 font-display">
                  <Mic className="w-4 h-4 text-brand-400" /> Voice log a meal
                </div>
                <button className="btn-ghost h-8 w-8 px-0" onClick={closeAll}><X className="w-4 h-4" /></button>
              </div>

              {supported === false && (
                <div className="text-xs text-warn mb-3 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5" /> Live dictation isn't supported in this browser. Type your meal below.
                </div>
              )}

              {(phase === "idle" || phase === "listening" || phase === "error") && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-line bg-bg-soft p-3 min-h-[88px] text-sm">
                    {transcript || interim ? (
                      <>
                        <span>{transcript}</span>
                        {interim && <span className="text-ink-faint italic"> {interim}</span>}
                      </>
                    ) : (
                      <span className="text-ink-faint">e.g. "oatmeal with a banana and a coffee"</span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {supported && phase !== "listening" && (
                      <button className="btn-warm" onClick={startListening}>
                        <Mic className="w-4 h-4" /> Speak
                      </button>
                    )}
                    {supported && phase === "listening" && (
                      <button className="btn-warm" onClick={stopListening}>
                        <MicOff className="w-4 h-4" /> Stop
                      </button>
                    )}
                    <button
                      className="btn-primary"
                      disabled={!transcript.trim()}
                      onClick={() => parseAndResolve(transcript)}
                    >
                      <Sparkles className="w-4 h-4" /> Parse
                    </button>
                  </div>

                  <details className="text-xs text-ink-dim">
                    <summary className="cursor-pointer flex items-center gap-1"><Type className="w-3 h-3" /> Or type instead</summary>
                    <textarea
                      value={transcript}
                      onChange={(e) => setTranscript(e.target.value)}
                      rows={3}
                      placeholder="oatmeal, banana, coffee"
                      className="mt-2 w-full rounded-lg bg-bg-soft border border-line p-2 text-sm"
                    />
                  </details>

                  {phase === "listening" && (
                    <div className="flex items-center gap-2 text-xs text-brand-400">
                      <span className="w-2 h-2 rounded-full bg-brand-500 animate-pulse" />
                      Listening… speak naturally, then hit Stop.
                    </div>
                  )}
                  {error && (
                    <div className="text-xs text-bad flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> {error}
                    </div>
                  )}
                </div>
              )}

              {(phase === "parsing" || phase === "resolving") && (
                <div className="py-10 text-center text-sm text-ink-dim flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-brand-400" />
                  {phase === "parsing" ? "Parsing what you said…" : "Looking up nutrition…"}
                </div>
              )}

              {phase === "review" && (
                <div className="space-y-3">
                  <div className="text-xs text-ink-faint">Review &amp; tweak grams, then log.</div>
                  <ul className="divide-y divide-line">
                    {items.map((it, i) => (
                      <li key={i} className="py-2 flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-[160px]">
                          <div className="text-sm">{it.name}</div>
                          <div className="text-[11px] text-ink-faint">
                            {it.match
                              ? <>matched <span className="text-ink-dim">{it.match.product_name}</span></>
                              : <span className="text-bad">no DB match</span>}
                          </div>
                        </div>
                        <input
                          type="number" min={0} step={5}
                          value={Math.round(it.grams)}
                          onChange={(e) => setItems((prev) => prev.map((x, idx) => idx === i ? { ...x, grams: Number(e.target.value || 0) } : x))}
                          className="w-20 h-9 rounded-lg bg-bg-soft border border-line px-2 text-sm tabular-nums"
                        />
                        <span className="text-[10px] text-ink-faint">g</span>
                        <button className="btn-ghost h-9 w-9 px-0" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2 pt-1">
                    <button className="btn-primary flex-1" onClick={logIt}>
                      <Plus className="w-4 h-4" /> Log {items.filter((x) => x.match).length} item{items.filter((x) => x.match).length === 1 ? "" : "s"}
                    </button>
                    <button className="btn-ghost" onClick={() => { setPhase("idle"); setItems([]); }}>
                      Redo
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
