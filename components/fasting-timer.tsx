"use client";
// Visual fasting timer. The progress ring fills sage→amber as the fast nears
// completion; once the user crosses the goal, the ring glows and remaining
// switches to "+Xh Xm overshoot" so they know they're past plan.
//
// Tick lives entirely in the component (no global timer); we update once a
// second using rAF-friendly setInterval.

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Hourglass, Play, Square, Check } from "lucide-react";
import { getSettings, saveSettings } from "@/lib/store";
import { computeFast, fmtDuration, fastHours, type FastPlan } from "@/lib/fasting";

const PLANS: FastPlan[] = ["none", "12:12", "14:10", "16:8", "18:6", "20:4"];

export function FastingTimer() {
  const [plan, setPlan] = useState<FastPlan>("none");
  const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let on = true;
    (async () => {
      const s = await getSettings();
      if (!on) return;
      setPlan((s.fastingPlan as FastPlan) || "none");
      setStartedAt(s.fastingStartedAt);
    })();
    return () => { on = false; };
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const state = useMemo(() => computeFast(plan, startedAt, now), [plan, startedAt, now]);
  const goalHit = state.active && state.remainingMs <= 0;

  async function startNow() {
    const ts = Date.now();
    setStartedAt(ts);
    await saveSettings({ fastingStartedAt: ts });
  }
  async function stop() {
    setStartedAt(undefined);
    await saveSettings({ fastingStartedAt: undefined });
  }
  async function pickPlan(p: FastPlan) {
    setPlan(p);
    if (p === "none") { setStartedAt(undefined); await saveSettings({ fastingPlan: p, fastingStartedAt: undefined }); }
    else await saveSettings({ fastingPlan: p });
  }

  // Ring math — radius 36, circumference 2πr ≈ 226.
  const r = 36;
  const C = 2 * Math.PI * r;
  const dash = state.active ? C * (1 - Math.min(1, state.pct)) : C;

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="font-display text-sm flex items-center gap-2">
          <Hourglass className="w-4 h-4 text-brand-400" /> Fasting
        </div>
        <select
          value={plan}
          onChange={(e) => pickPlan(e.target.value as FastPlan)}
          className="h-8 rounded-lg bg-bg-soft border border-line px-2 text-xs"
        >
          {PLANS.map((p) => <option key={p} value={p}>{p === "none" ? "off" : p}</option>)}
        </select>
      </div>

      {plan === "none" ? (
        <div className="text-sm text-ink-dim">Pick a plan above to start a window. 16:8 is a popular starting point.</div>
      ) : (
        <div className="flex items-center gap-4">
          <div className="relative w-24 h-24 shrink-0">
            <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
              <circle cx="40" cy="40" r={r} fill="none" stroke="#2a2420" strokeWidth="6" />
              <motion.circle
                cx="40" cy="40" r={r} fill="none"
                stroke={goalHit ? "#5cb874" : "#f59e0b"}
                strokeWidth="6"
                strokeLinecap="round"
                style={{ strokeDasharray: C }}
                animate={{ strokeDashoffset: dash }}
                transition={{ type: "tween", duration: 0.5 }}
                className={goalHit ? "ring-celebrate" : ""}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-[10px] text-ink-faint uppercase tracking-wider">{plan}</div>
              <div className="text-base tabular-nums">{Math.round((state.pct ?? 0) * 100)}%</div>
            </div>
          </div>
          <div className="flex-1 min-w-0">
            {state.active ? (
              <>
                <div className="text-xs text-ink-faint">Elapsed</div>
                <div className="text-lg tabular-nums">{fmtDuration(state.elapsedMs)} <span className="text-ink-faint text-xs">/ {fastHours(plan)}h</span></div>
                <div className="text-xs mt-1">
                  {goalHit ? (
                    <span className="text-brand-400 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Goal hit · +{fmtDuration(-state.remainingMs)} over</span>
                  ) : (
                    <span className="text-ink-dim">{fmtDuration(state.remainingMs)} remaining</span>
                  )}
                </div>
                <button onClick={stop} className="btn-ghost h-8 px-2 mt-2 text-xs">
                  <Square className="w-3.5 h-3.5" /> End fast
                </button>
              </>
            ) : (
              <>
                <div className="text-sm text-ink-dim">Not fasting right now.</div>
                <button onClick={startNow} className="btn-warm h-8 px-3 mt-2 text-xs">
                  <Play className="w-3.5 h-3.5" /> Start {plan} fast
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
