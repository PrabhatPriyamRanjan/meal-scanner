"use client";
// Barcode capture using the browser-native BarcodeDetector API (Chrome / Edge
// / modern Safari). When unsupported, we fall back to a manual entry box so
// the experience never feels broken — the user can read the digits off the
// pack themselves.
//
// Lifecycle: stream the rear camera into a hidden <video>, run BarcodeDetector
// every 400 ms over a snapshot canvas, stop on first detect → fetch
// /api/lookup-code. We do NOT keep the stream open longer than needed; users
// notice the camera light.

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Barcode, Loader2, X, Plus, AlertTriangle, Check } from "lucide-react";
import { saveManualMeal } from "@/lib/store";
import type { FoodMatch } from "@/lib/types";
import { AllergenWarningInline } from "./allergen-warnings";

type Phase = "idle" | "scanning" | "looking-up" | "found" | "not-found" | "error";

export function BarcodeScanner({ onLogged }: { onLogged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [code, setCode] = useState<string>("");
  const [match, setMatch] = useState<FoodMatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grams, setGrams] = useState(100);
  const [supported, setSupported] = useState<boolean | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const tickRef = useRef<any>(null);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "BarcodeDetector" in window);
  }, []);

  useEffect(() => {
    if (!open || phase !== "scanning") return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const Detector: any = (window as any).BarcodeDetector;
        const detector = new Detector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"] });
        tickRef.current = setInterval(async () => {
          if (!videoRef.current || !canvasRef.current) return;
          const v = videoRef.current; const c = canvasRef.current;
          if (v.videoWidth === 0) return;
          c.width = v.videoWidth; c.height = v.videoHeight;
          const ctx = c.getContext("2d"); if (!ctx) return;
          ctx.drawImage(v, 0, 0);
          try {
            const codes = await detector.detect(c);
            if (codes && codes.length) {
              const raw = String(codes[0].rawValue || "").replace(/\D+/g, "");
              if (raw.length >= 6) await onDetect(raw);
            }
          } catch {}
        }, 400);
      } catch (e: any) {
        setPhase("error");
        setError(e?.message ?? "Couldn't access camera");
      }
    })();
    return () => {
      cancelled = true;
      if (tickRef.current) clearInterval(tickRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open, phase]);

  async function onDetect(raw: string) {
    if (tickRef.current) clearInterval(tickRef.current);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    setCode(raw);
    setPhase("looking-up");
    try {
      const r = await fetch(`/api/lookup-code?code=${encodeURIComponent(raw)}`);
      const j = await r.json();
      if (!j.ok || !j.match) { setPhase("not-found"); return; }
      setMatch(j.match);
      setPhase("found");
    } catch (e: any) {
      setPhase("error");
      setError(e?.message ?? "Lookup failed");
    }
  }

  async function manualLookup() {
    const cleaned = code.replace(/\D+/g, "");
    if (cleaned.length < 6) { setError("Enter a valid barcode (≥6 digits)"); return; }
    setPhase("looking-up");
    try {
      const r = await fetch(`/api/lookup-code?code=${encodeURIComponent(cleaned)}`);
      const j = await r.json();
      if (!j.ok || !j.match) { setPhase("not-found"); return; }
      setMatch(j.match);
      setPhase("found");
    } catch (e: any) {
      setPhase("error");
      setError(e?.message ?? "Lookup failed");
    }
  }

  async function logIt() {
    if (!match) return;
    await saveManualMeal({
      title: match.product_name || "Scanned product",
      items: [{ match, grams }],
      meal_kind: "snack",
    });
    onLogged?.();
    closeAll();
  }

  function closeAll() {
    if (tickRef.current) clearInterval(tickRef.current);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setOpen(false); setPhase("idle"); setMatch(null); setCode(""); setError(null); setGrams(100);
  }

  return (
    <>
      <button className="btn-ghost h-9 px-3 text-sm" onClick={() => { setOpen(true); setPhase(supported ? "scanning" : "idle"); }}>
        <Barcode className="w-4 h-4" /> Scan barcode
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
              className="card p-5 w-full max-w-md"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 font-display">
                  <Barcode className="w-4 h-4 text-brand-400" /> Scan barcode
                </div>
                <button className="btn-ghost h-8 w-8 px-0" onClick={closeAll}><X className="w-4 h-4" /></button>
              </div>

              {supported === false && (
                <div className="text-xs text-warn mb-3 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5" /> Live scanning isn't supported in this browser. Type the code below.
                </div>
              )}

              {phase === "scanning" && (
                <div className="aspect-video rounded-xl overflow-hidden border border-line bg-bg-soft relative">
                  {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                  <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <motion.div
                      initial={{ opacity: 0.4 }}
                      animate={{ opacity: [0.4, 0.9, 0.4] }}
                      transition={{ repeat: Infinity, duration: 1.6 }}
                      className="w-3/4 h-1/2 border-2 border-brand-400/70 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {phase === "looking-up" && (
                <div className="py-10 text-center text-sm text-ink-dim flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-brand-400" />
                  Looking up <span className="tabular-nums">{code}</span>…
                </div>
              )}

              {phase === "found" && match && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-brand-500/30 bg-brand-500/5 p-4">
                    <div className="text-sm font-medium">{match.product_name}</div>
                    {match.brands && <div className="text-xs text-ink-faint">{match.brands}</div>}
                    <div className="text-xs text-ink-dim mt-2 tabular-nums">
                      per 100g · {Math.round(match.kcal_100g ?? 0)} kcal · P {(match.proteins_100g ?? 0).toFixed(1)}g · C {(match.carbohydrates_100g ?? 0).toFixed(1)}g · F {(match.fat_100g ?? 0).toFixed(1)}g
                    </div>
                    <div className="mt-2">
                      <AllergenWarningInline name={match.product_name} productName={match.product_name} brand={match.brands} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-ink-dim">
                    Grams eaten
                    <input type="number" value={grams} min={0} step={5}
                      onChange={(e) => setGrams(Math.max(0, Number(e.target.value || 0)))}
                      className="w-24 h-9 rounded-lg bg-bg-soft border border-line px-2 text-sm tabular-nums" />
                  </label>
                  <button className="btn-warm w-full" onClick={logIt}>
                    <Plus className="w-4 h-4" /> Log to today
                  </button>
                </div>
              )}

              {phase === "not-found" && (
                <div className="py-6 text-center text-sm text-ink-dim space-y-2">
                  <div>No match for <span className="tabular-nums">{code}</span>.</div>
                  <div className="text-xs text-ink-faint">The product may not be in OFF yet — try the photo scanner instead.</div>
                </div>
              )}

              {phase === "error" && (
                <div className="py-6 text-center text-sm text-bad">
                  <AlertTriangle className="w-4 h-4 inline mr-1" /> {error}
                </div>
              )}

              {(phase === "idle" || phase === "not-found" || phase === "error") && (
                <div className="mt-3 flex gap-2">
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Enter barcode digits"
                    inputMode="numeric"
                    className="flex-1 h-9 rounded-lg bg-bg-soft border border-line px-3 text-sm tabular-nums"
                  />
                  <button className="btn-primary h-9 px-3 text-sm" onClick={manualLookup}>
                    <Check className="w-4 h-4" /> Look up
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
